import { OrderStatus } from "@prisma/client";
import httpStatus from "http-status";
import prisma from "../../../shared/prisma";
import ApiError from "../../../errors/ApiErrors";
import { roundMoney, toCents, fromCents } from "../../../utils/money";

const SALE_STATES: OrderStatus[] = [OrderStatus.PAID, OrderStatus.FULFILLED, OrderStatus.REFUNDED];
const PAID_STATES: OrderStatus[] = [OrderStatus.PAID, OrderStatus.FULFILLED];
const ROW_LIMIT = 50000;
export const REPORT_TZ = "America/Los_Angeles";

/* ------------------------------ customers ------------------------------ */

export const encodeCustomerKey = (email: string) => Buffer.from(email.toLowerCase(), "utf8").toString("base64url");

export const decodeCustomerKey = (key: string) => {
  const email = Buffer.from(key, "base64url").toString("utf8").trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid customer key");
  }
  return email;
};

const getCustomerDetail = async (key: string, page: number, limit: number) => {
  const email = decodeCustomerKey(key);
  const where = { customerEmail: email };

  const [orders, total, spent, firstOrder, note, latestName] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true, orderNumber: true, status: true, totalAmount: true, currency: true,
        paidAt: true, fulfilledAt: true, createdAt: true,
        items: { select: { id: true, itemTitle: true, itemNumber: true, quantity: true } },
      },
    }),
    prisma.order.count({ where }),
    prisma.order.aggregate({
      where: { ...where, status: { in: PAID_STATES } },
      _sum: { totalAmount: true },
      _count: { _all: true },
      _max: { paidAt: true },
    }),
    prisma.order.findFirst({ where, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    prisma.customerNote.findUnique({ where: { email } }),
    prisma.order.findFirst({ where: { ...where, customerName: { not: null } }, orderBy: { createdAt: "desc" }, select: { customerName: true } }),
  ]);

  // Someone who made an account but has not ordered yet is still a customer.
  const account = await prisma.user.findFirst({
    where: { email, role: "USER" },
    select: { firstName: true, lastName: true, phoneNumber: true, createdAt: true, mailingListOptIn: true },
  });
  if (total === 0 && !account) throw new ApiError(httpStatus.NOT_FOUND, "Customer not found");

  const accountName = account ? `${account.firstName} ${account.lastName ?? ""}`.trim() : null;
  const subscribed = await prisma.mailingListSubscriber.findUnique({ where: { email }, select: { id: true } });

  const paidOrders = spent._count._all;
  return {
    email,
    name: accountName ?? latestName?.customerName ?? null,
    hasAccount: !!account,
    joinedAt: account?.createdAt ?? null,
    phone: account?.phoneNumber ?? null,
    mailingList: !!subscribed || !!account?.mailingListOptIn,
    paidOrders,
    totalSpent: roundMoney(spent._sum.totalAmount ?? 0),
    firstOrderAt: firstOrder?.createdAt ?? null,
    lastPaidAt: spent._max.paidAt,
    isRepeat: paidOrders > 1,
    note: note ? { text: note.note, updatedAt: note.updatedAt } : null,
    orders,
    meta: { page, limit, total },
  };
};

const getCustomerEvents = async (key: string) => {
  const email = decodeCustomerKey(key);
  const events = await prisma.orderEvent.findMany({
    where: { order: { customerEmail: email } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
    select: { id: true, type: true, meta: true, createdAt: true, order: { select: { id: true, orderNumber: true } } },
  });
  return events;
};

const setCustomerNote = async (key: string, note: string, adminUserId: string) => {
  const email = decodeCustomerKey(key);
  const exists =
    (await prisma.order.findFirst({ where: { customerEmail: email }, select: { id: true } })) ??
    (await prisma.user.findFirst({ where: { email, role: "USER" }, select: { id: true } }));
  if (!exists) throw new ApiError(httpStatus.NOT_FOUND, "Customer not found");
  const text = note.trim();
  if (!text) {
    await prisma.customerNote.deleteMany({ where: { email } });
    return { note: null };
  }
  const saved = await prisma.customerNote.upsert({
    where: { email },
    create: { email, note: text, updatedById: adminUserId },
    update: { note: text, updatedById: adminUserId },
  });
  return { note: { text: saved.note, updatedAt: saved.updatedAt } };
};

/* ------------------------------- reports ------------------------------- */

export type Bucket = "day" | "week" | "month";

const partsFormatter = (tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });

/** Calendar day (YYYY-MM-DD) of an instant in the report time zone. */
export const dayInZone = (d: Date, tz: string = REPORT_TZ) => partsFormatter(tz).format(d);

/** Start label of the bucket a day belongs to. Weeks start on Monday. */
export const bucketOf = (day: string, bucket: Bucket) => {
  if (bucket === "day") return day;
  if (bucket === "month") return `${day.slice(0, 7)}-01`;
  const dt = new Date(`${day}T00:00:00Z`);
  const dow = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().slice(0, 10);
};

/** The UTC instant of local midnight for a calendar day in the zone. */
const zoneMidnight = (day: string, tz: string) => {
  const guess = new Date(`${day}T00:00:00Z`);
  for (const offsetH of [8, 7, 0, 1, 2, 3, 4, 5, 6, 9, 10, 11, 12, -1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -11]) {
    const cand = new Date(guess.getTime() + offsetH * 3600_000);
    if (dayInZone(cand, tz) === day && dayInZone(new Date(cand.getTime() - 1), tz) !== day) return cand;
  }
  return guess;
};

interface ReportInput { from: string; to: string; bucket: Bucket; tz?: string }

const cache = new Map<string, { at: number; data: unknown }>();
const CACHE_MS = 60_000;

const getSalesReport = async (input: ReportInput): Promise<Report> => {
  const tz = input.tz ?? REPORT_TZ;
  const key = `${input.from}|${input.to}|${input.bucket}|${tz}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data as Report;
  const data = await build(input, tz);
  cache.set(key, { at: Date.now(), data });
  if (cache.size > 50) cache.delete(cache.keys().next().value as string);
  return data;
};

const build = async ({ from, to, bucket }: ReportInput, tz: string) => {
  const start = zoneMidnight(from, tz);
  const endDay = new Date(`${to}T00:00:00Z`);
  endDay.setUTCDate(endDay.getUTCDate() + 1);
  const end = zoneMidnight(endDay.toISOString().slice(0, 10), tz);

  const orders = await prisma.order.findMany({
    where: { status: { in: SALE_STATES }, paidAt: { gte: start, lt: end } },
    orderBy: { paidAt: "asc" },
    take: ROW_LIMIT + 1,
    select: {
      id: true, customerEmail: true, status: true, totalAmount: true, provider: true, paidAt: true, fulfilledAt: true,
      items: { select: { itemTitle: true, itemNumber: true, quantity: true, unitPrice: true, catalogItem: { select: { category: { select: { name: true } } } } } },
    },
  });
  const truncated = orders.length > ROW_LIMIT;
  if (truncated) orders.pop();

  // Who had bought before the range started: for new versus repeat.
  const emails = [...new Set(orders.map((o) => o.customerEmail))];
  const earlier = emails.length
    ? await prisma.order.findMany({
        where: { customerEmail: { in: emails }, status: { in: SALE_STATES }, paidAt: { lt: start } },
        distinct: ["customerEmail"],
        select: { customerEmail: true },
      })
    : [];
  const returning = new Set(earlier.map((e) => e.customerEmail));

  let grossC = 0, refundedC = 0;
  const series = new Map<string, { gross: number; refunded: number; orders: number }>();
  const byProvider = new Map<string, { orders: number; cents: number }>();
  const byCategory = new Map<string, { units: number; cents: number }>();
  const byItem = new Map<string, { title: string; itemNumber: string | null; units: number; cents: number }>();
  const seen = new Set<string>();
  let newBuyers = 0, repeatBuyers = 0;
  const waits: number[] = [];

  for (const o of orders) {
    const c = toCents(o.totalAmount);
    grossC += c;
    const refunded = o.status === OrderStatus.REFUNDED;
    if (refunded) refundedC += c;
    const b = bucketOf(dayInZone(o.paidAt as Date, tz), bucket);
    const s = series.get(b) ?? { gross: 0, refunded: 0, orders: 0 };
    s.gross += c; s.orders += 1; if (refunded) s.refunded += c;
    series.set(b, s);

    const p = byProvider.get(o.provider ?? "UNKNOWN") ?? { orders: 0, cents: 0 };
    p.orders += 1; p.cents += c; byProvider.set(o.provider ?? "UNKNOWN", p);

    if (!seen.has(o.customerEmail)) {
      seen.add(o.customerEmail);
      if (returning.has(o.customerEmail)) repeatBuyers++; else newBuyers++;
    }
    if (o.fulfilledAt && o.paidAt) waits.push(o.fulfilledAt.getTime() - o.paidAt.getTime());

    for (const it of o.items) {
      const lc = toCents(it.unitPrice) * it.quantity;
      const cat = it.catalogItem?.category?.name ?? "Other";
      const cv = byCategory.get(cat) ?? { units: 0, cents: 0 };
      cv.units += it.quantity; cv.cents += lc; byCategory.set(cat, cv);
      const ik = it.itemNumber ?? it.itemTitle;
      const iv = byItem.get(ik) ?? { title: it.itemTitle, itemNumber: it.itemNumber, units: 0, cents: 0 };
      iv.units += it.quantity; iv.cents += lc; byItem.set(ik, iv);
    }
  }

  waits.sort((a, b) => a - b);
  const median = waits.length ? waits[Math.floor(waits.length / 2)] : null;
  const hours = (ms: number | null) => (ms === null ? null : Math.round((ms / 3600_000) * 10) / 10);
  const netC = grossC - refundedC;

  return {
    range: { from, to, bucket, tz },
    truncated,
    summary: {
      gross: fromCents(grossC),
      refunded: fromCents(refundedC),
      net: fromCents(netC),
      orders: orders.length,
      averageOrderValue: orders.length ? fromCents(Math.round(grossC / orders.length)) : 0,
      newCustomers: newBuyers,
      returningCustomers: repeatBuyers,
    },
    series: [...series.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, v]) => ({
      date, orders: v.orders, gross: fromCents(v.gross), refunded: fromCents(v.refunded), net: fromCents(v.gross - v.refunded),
    })),
    byCategory: [...byCategory.entries()].map(([name, v]) => ({ name, units: v.units, revenue: fromCents(v.cents) })).sort((a, b) => b.revenue - a.revenue),
    topItems: [...byItem.values()].map((v) => ({ title: v.title, itemNumber: v.itemNumber, units: v.units, revenue: fromCents(v.cents) })).sort((a, b) => b.revenue - a.revenue).slice(0, 20),
    byProvider: [...byProvider.entries()].map(([provider, v]) => ({ provider, orders: v.orders, revenue: fromCents(v.cents) })).sort((a, b) => b.revenue - a.revenue),
    fulfilment: { delivered: waits.length, medianHours: hours(median), slowestHours: hours(waits.length ? waits[waits.length - 1] : null) },
  };
};

const csvCell = (value: string | number) => {
  const text = String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};
const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";

type Report = Awaited<ReturnType<typeof build>>;

const reportCsv = (report: Report, block: string) => {
  switch (block) {
    case "categories":
      return toCsv([["Category", "Units", "Revenue (USD)"], ...report.byCategory.map((r) => [r.name, r.units, r.revenue.toFixed(2)])]);
    case "items":
      return toCsv([["Item", "Item number", "Units", "Revenue (USD)"], ...report.topItems.map((r) => [r.title, r.itemNumber ?? "", r.units, r.revenue.toFixed(2)])]);
    case "providers":
      return toCsv([["Provider", "Orders", "Revenue (USD)"], ...report.byProvider.map((r) => [r.provider, r.orders, r.revenue.toFixed(2)])]);
    default:
      return toCsv([["Date", "Orders", "Gross (USD)", "Refunded (USD)", "Net (USD)"], ...report.series.map((r) => [r.date, r.orders, r.gross.toFixed(2), r.refunded.toFixed(2), r.net.toFixed(2)])]);
  }
};

export const OrderInsightsService = {
  getCustomerDetail,
  getCustomerEvents,
  setCustomerNote,
  getSalesReport,
  reportCsv,
};
