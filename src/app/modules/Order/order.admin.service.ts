import { OrderEventType, OrderStatus, OutboxStatus, Prisma } from "@prisma/client";
import httpStatus from "http-status";
import ApiError from "../../../errors/ApiErrors";
import prisma from "../../../shared/prisma";
import logger from "../../../utils/logger";
import { roundMoney } from "../../../utils/money";
import { recordOrderEvent } from "./order.events";
import { forget, memo } from "../../../utils/ttlCache";

export interface IAdminOrderFilter {
  status?: OrderStatus;
  /** "pending" = paid orders still waiting for their links, oldest first. */
  fulfillment?: "pending";
  searchTerm?: string;
}

// What the admin needs to email the buyer their links: who bought, which item numbers,
// and the delivery link stored on each line at purchase time.
const ADMIN_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  customerEmail: true,
  customerName: true,
  totalAmount: true,
  currency: true,
  provider: true,
  paidAt: true,
  fulfilledAt: true,
  fulfillmentNote: true,
  createdAt: true,
  updatedAt: true,
  items: {
    select: {
      id: true,
      itemNumber: true,
      itemTitle: true,
      quantity: true,
      unitPrice: true,
      deliveryUrl: true,
    },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.OrderSelect;

const getOrders = async (
  filter: IAdminOrderFilter,
  pagination: { page: number; limit: number }
) => {
  const conditions: Prisma.OrderWhereInput[] = [];

  if (filter.fulfillment === "pending") {
    conditions.push({ status: OrderStatus.PAID });
  } else if (filter.status) {
    conditions.push({ status: filter.status });
  }

  if (filter.searchTerm) {
    const search: Prisma.OrderWhereInput[] = [
      { customerEmail: { contains: filter.searchTerm, mode: "insensitive" } },
      { customerName: { contains: filter.searchTerm, mode: "insensitive" } },
    ];
    // "10,001" or "10001" also finds the order by its number.
    const asNumber = Number(filter.searchTerm.replace(/,/g, ""));
    if (Number.isInteger(asNumber) && asNumber > 0 && asNumber < 2147483647) {
      search.push({ orderNumber: asNumber });
    }
    conditions.push({ OR: search });
  }

  const where: Prisma.OrderWhereInput =
    conditions.length > 0 ? { AND: conditions } : {};
  const { page, limit } = pagination;

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      select: ADMIN_ORDER_SELECT,
      orderBy:
        filter.fulfillment === "pending"
          ? [{ paidAt: "asc" }, { id: "asc" }]
          : [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.order.count({ where }),
  ]);

  return { meta: { page, limit, total }, data: orders };
};

const getOrderById = async (orderId: string) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: ADMIN_ORDER_SELECT,
  });

  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, "Order not found");
  }

  return order;
};

/**
 * Moves an order between PAID ("links not sent yet") and FULFILLED ("links sent").
 * The status only changes if the order is still in the expected state, so two
 * admins clicking at once, or a double click, cannot corrupt it; repeating the
 * same action is a no-op. Every real change is written to the audit log.
 */
const changeDeliveryState = async (
  orderId: string,
  adminUserId: string,
  from: OrderStatus,
  to: OrderStatus,
  auditAction: string,
  note?: string
) => {
  const sending = to === OrderStatus.FULFILLED;
  const changed = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.updateMany({
      where: { id: orderId, status: from },
      data: {
        status: to,
        fulfilledAt: sending ? new Date() : null,
        fulfilledById: sending ? adminUserId : null,
        fulfillmentNote: sending ? note ?? null : null,
      },
    });

    if (updated.count === 1) {
      await recordOrderEvent(
        tx,
        orderId,
        sending ? OrderEventType.LINKS_SENT : OrderEventType.LINKS_UNSENT,
        adminUserId,
        note ? { note } : undefined
      );
      await tx.auditLog.create({
        data: {
          userId: adminUserId,
          action: auditAction,
          details: `order=${orderId}`,
        },
      });
      return true;
    }
    return false;
  });

  const order = await getOrderById(orderId);

  if (!changed && order.status !== to) {
    throw new ApiError(
      httpStatus.CONFLICT,
      `This order is ${order.status} and cannot be changed to ${to}`
    );
  }

  if (changed) {
    forget("overview:");
    logger.info(`Order ${orderId} ${from} -> ${to} by admin ${adminUserId}`);
  }

  return order;
};

const markLinksSent = (orderId: string, adminUserId: string, note?: string) =>
  changeDeliveryState(
    orderId,
    adminUserId,
    OrderStatus.PAID,
    OrderStatus.FULFILLED,
    "ORDER_LINKS_SENT",
    note
  );

/**
 * Marks up to 50 paid orders as links sent in one transaction. Orders that are not
 * PAID any more are skipped, so repeating the request is harmless.
 */
const markLinksSentBulk = async (orderIds: string[], adminUserId: string) => {
  const ids = [...new Set(orderIds)];
  const updatedIds = await prisma.$transaction(async (tx) => {
    const waiting = await tx.order.findMany({
      where: { id: { in: ids }, status: OrderStatus.PAID },
      select: { id: true },
    });
    const waitingIds = waiting.map((o) => o.id);
    if (waitingIds.length === 0) return [] as string[];

    const updated = await tx.order.updateMany({
      where: { id: { in: waitingIds }, status: OrderStatus.PAID },
      data: {
        status: OrderStatus.FULFILLED,
        fulfilledAt: new Date(),
        fulfilledById: adminUserId,
      },
    });
    if (updated.count > 0) {
      await tx.orderEvent.createMany({
        data: waitingIds.map((orderId) => ({
          orderId,
          type: OrderEventType.LINKS_SENT,
          actorId: adminUserId,
          meta: { bulk: true },
        })),
      });
      await tx.auditLog.create({
        data: { userId: adminUserId, action: "ORDER_LINKS_SENT_BULK", details: `orders=${waitingIds.length}` },
      });
    }
    return waitingIds;
  });

  forget("overview:");
  logger.info(`Bulk links sent: ${updatedIds.length} of ${ids.length} orders by admin ${adminUserId}`);
  return { updated: updatedIds.length, skipped: ids.length - updatedIds.length };
};

/** Records that an order was refunded by hand in Stripe or PayPal. No money moves here. */
const markRefunded = async (orderId: string, adminUserId: string, note?: string) => {
  const changed = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.updateMany({
      where: { id: orderId, status: { in: [OrderStatus.PAID, OrderStatus.FULFILLED] } },
      data: { status: OrderStatus.REFUNDED },
    });
    if (updated.count === 1) {
      await recordOrderEvent(tx, orderId, OrderEventType.REFUNDED, adminUserId, note ? { note } : undefined);
      await tx.auditLog.create({ data: { userId: adminUserId, action: "ORDER_MARKED_REFUNDED", details: `order=${orderId}` } });
    }
    return updated.count === 1;
  });

  forget("overview:");
  const order = await getOrderById(orderId);
  if (!changed && order.status !== OrderStatus.REFUNDED) {
    throw new ApiError(httpStatus.CONFLICT, `This order is ${order.status} and cannot be marked as refunded`);
  }
  return order;
};

/** A private note on the order's timeline. */
const addOrderNote = async (orderId: string, adminUserId: string, note: string) => {
  const exists = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
  if (!exists) throw new ApiError(httpStatus.NOT_FOUND, "Order not found");
  await recordOrderEvent(prisma, orderId, OrderEventType.NOTE_ADDED, adminUserId, { note });
  return getOrderEvents(orderId);
};

/** The order's timeline, newest first, with the email of the admin who acted. */
const getOrderEvents = async (orderId: string) => {
  const events = await prisma.orderEvent.findMany({
    where: { orderId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });
  const actorIds = [...new Set(events.map((e) => e.actorId).filter((id): id is string => !!id))];
  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, email: true } })
    : [];
  const emailOf = new Map(actors.map((a) => [a.id, a.email]));
  return events.map((e) => ({
    id: e.id,
    orderId: e.orderId,
    type: e.type,
    actor: e.actorId ? emailOf.get(e.actorId) ?? "admin" : "system",
    meta: e.meta,
    createdAt: e.createdAt,
  }));
};

/** Undo for a mis-click. */
const markLinksNotSent = (orderId: string, adminUserId: string) =>
  changeDeliveryState(
    orderId,
    adminUserId,
    OrderStatus.FULFILLED,
    OrderStatus.PAID,
    "ORDER_LINKS_SENT_UNDONE"
  );


const PAID_STATES: OrderStatus[] = [OrderStatus.PAID, OrderStatus.FULFILLED];
const OVERVIEW_ROW_LIMIT = 20000;

const dayKey = (d: Date) => d.toISOString().slice(0, 10);
const round2 = roundMoney;

/**
 * Numbers for the admin overview page. "Sales" means orders that are PAID or FULFILLED,
 * counted on the day they were paid. Days are UTC days, and every day in the range is
 * present in the series (zero when nothing sold) so the chart has no gaps.
 */
const OVERVIEW_CACHE_MS = 30_000;

const getOverview = (days: number) => memo(`overview:${days}`, OVERVIEW_CACHE_MS, () => buildOverview(days));

const buildOverview = async (days: number) => {
  const end = new Date();
  const start = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - (days - 1))
  );

  const [paidOrders, statusGroups, lines, recent, itemCount, categoryCount, allTime] =
    await Promise.all([
      prisma.order.findMany({
        where: { status: { in: PAID_STATES }, paidAt: { gte: start } },
        select: { paidAt: true, totalAmount: true },
        take: OVERVIEW_ROW_LIMIT,
      }),
      prisma.order.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.orderItem.findMany({
        where: { order: { status: { in: PAID_STATES }, paidAt: { gte: start } } },
        select: {
          itemNumber: true,
          itemTitle: true,
          quantity: true,
          unitPrice: true,
          catalogItem: { select: { itemNumber: true, category: { select: { name: true } } } },
        },
        take: OVERVIEW_ROW_LIMIT,
      }),
      prisma.order.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 6,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          customerEmail: true,
          customerName: true,
          totalAmount: true,
          createdAt: true,
        },
      }),
      prisma.catalogItem.count({ where: { isPublished: true } }),
      prisma.category.count(),
      prisma.order.aggregate({
        where: { status: { in: PAID_STATES } },
        _sum: { totalAmount: true },
        _count: { _all: true },
      }),
    ]);

  const series: { date: string; revenue: number; orders: number }[] = [];
  const index = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    index.set(dayKey(d), series.length);
    series.push({ date: dayKey(d), revenue: 0, orders: 0 });
  }
  for (const o of paidOrders) {
    if (!o.paidAt) continue;
    const at = index.get(dayKey(o.paidAt));
    if (at === undefined) continue;
    series[at].revenue = roundMoney(series[at].revenue + o.totalAmount);
    series[at].orders += 1;
  }
  series.forEach((p) => (p.revenue = round2(p.revenue)));

  // An order line keeps a copy of the title it was bought under. If the catalog item behind it
  // was later removed and added again, find the current item by that title so the number and
  // category still come out right.
  const unlinkedTitles = [...new Set(lines.filter((l) => !l.catalogItem).map((l) => l.itemTitle))];
  const currentByTitle = new Map<string, { itemNumber: string | null; category: string | null }>();
  if (unlinkedTitles.length > 0) {
    const current = await prisma.catalogItem.findMany({
      where: { title: { in: unlinkedTitles } },
      select: { title: true, itemNumber: true, category: { select: { name: true } } },
    });
    for (const c of current) currentByTitle.set(c.title, { itemNumber: c.itemNumber, category: c.category?.name ?? null });
  }

  const byItem = new Map<string, { itemNumber: string | null; title: string; quantity: number; revenue: number }>();
  const byCategory = new Map<string, { category: string; quantity: number; revenue: number }>();
  for (const l of lines) {
    const amount = roundMoney(l.unitPrice * l.quantity);
    const fallback = l.catalogItem ? null : currentByTitle.get(l.itemTitle);
    const itemNumber = l.catalogItem?.itemNumber ?? fallback?.itemNumber ?? l.itemNumber ?? null;
    const itemKey = `${itemNumber ?? ""}|${l.itemTitle}`;
    const item = byItem.get(itemKey) ?? { itemNumber, title: l.itemTitle, quantity: 0, revenue: 0 };
    item.quantity += l.quantity;
    item.revenue = roundMoney(item.revenue + amount);
    byItem.set(itemKey, item);

    const name = l.catalogItem?.category?.name ?? fallback?.category ?? "Other";
    const cat = byCategory.get(name) ?? { category: name, quantity: 0, revenue: 0 };
    cat.quantity += l.quantity;
    cat.revenue = roundMoney(cat.revenue + amount);
    byCategory.set(name, cat);
  }

  const statusCounts: Record<string, number> = {};
  for (const g of statusGroups) statusCounts[g.status] = g._count._all;

  const revenue = round2(series.reduce((s, p) => s + p.revenue, 0));
  const orders = series.reduce((s, p) => s + p.orders, 0);

  return {
    rangeDays: days,
    totals: {
      revenue,
      orders,
      averageOrder: orders > 0 ? round2(revenue / orders) : 0,
      allTimeRevenue: round2(allTime._sum.totalAmount ?? 0),
      allTimeOrders: allTime._count._all,
      awaitingLinks: statusCounts[OrderStatus.PAID] ?? 0,
      needsReview: (statusCounts[OrderStatus.REVIEW] ?? 0) + (statusCounts[OrderStatus.DISPUTED] ?? 0),
      publishedItems: itemCount,
      categories: categoryCount,
    },
    series,
    statusCounts,
    topItems: [...byItem.values()]
      .map((i) => ({ ...i, revenue: round2(i.revenue) }))
      .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
      .slice(0, 6),
    categories: [...byCategory.values()]
      .map((c) => ({ ...c, revenue: round2(c.revenue) }))
      .sort((a, b) => b.revenue - a.revenue),
    recentOrders: recent,
  };
};

export interface IAdminCustomerFilter {
  searchTerm?: string;
}

/**
 * The email list: one row per buyer email, built from orders that were actually paid
 * (PAID or FULFILLED). Emails are lower-cased when an order is created, so grouping by
 * the stored value never splits one person in two.
 */
/** Receipt emails and whether each one reached the customer. */
const getEmails = async (
  filter: { status?: OutboxStatus },
  pagination: { page: number; limit: number }
) => {
  const where: Prisma.OutboxEventWhereInput = filter.status ? { status: filter.status } : {};
  const { page, limit } = pagination;

  const [rows, total, groups] = await Promise.all([
    prisma.outboxEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.outboxEvent.count({ where }),
    prisma.outboxEvent.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);

  const counts: Record<string, number> = { PENDING: 0, PROCESSING: 0, SENT: 0, FAILED: 0 };
  for (const g of groups) counts[g.status] = g._count._all;

  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const data = rows.map((r) => {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    return {
      id: r.id,
      orderId: r.orderId,
      orderNumber: typeof p.orderNumber === "number" ? p.orderNumber : Number(p.orderNumber) || null,
      customerEmail: text(p.customerEmail),
      customerName: text(p.customerName),
      totalAmount: typeof p.totalAmount === "number" ? p.totalAmount : null,
      status: r.status,
      attempts: r.attempts,
      lastError: r.lastError,
      nextRetryAt: r.nextRetryAt,
      sentAt: r.sentAt,
      createdAt: r.createdAt,
    };
  });

  return { meta: { page, limit, total }, counts, data };
};

/** Puts a failed or waiting email back in the queue so the worker sends it again. */
const retryEmail = async (id: string) => {
  const event = await prisma.outboxEvent.findUnique({ where: { id } });
  if (!event) throw new ApiError(httpStatus.NOT_FOUND, "Email not found");
  if (event.status === OutboxStatus.SENT) {
    throw new ApiError(httpStatus.BAD_REQUEST, "This email was already sent");
  }
  if (event.status === OutboxStatus.PROCESSING) {
    throw new ApiError(httpStatus.BAD_REQUEST, "This email is being sent right now");
  }
  await prisma.outboxEvent.update({
    where: { id },
    data: { status: OutboxStatus.PENDING, attempts: 0, nextRetryAt: new Date(), lockedAt: null },
  });
  return { id };
};

const getCustomers = async (
  filter: IAdminCustomerFilter,
  pagination: { page: number; limit: number }
) => {
  const where: Prisma.OrderWhereInput = {
    status: { in: PAID_STATES },
    ...(filter.searchTerm
      ? {
          OR: [
            { customerEmail: { contains: filter.searchTerm, mode: "insensitive" } },
            { customerName: { contains: filter.searchTerm, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const { page, limit } = pagination;

  const [groups, everyone] = await Promise.all([
    prisma.order.groupBy({
      by: ["customerEmail"],
      where,
      _count: { _all: true },
      _sum: { totalAmount: true },
      _max: { createdAt: true },
      orderBy: [{ _max: { createdAt: "desc" } }, { customerEmail: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.order.groupBy({ by: ["customerEmail"], where }),
  ]);

  const emails = groups.map((g) => g.customerEmail);
  const named = emails.length
    ? await prisma.order.findMany({
        where: { customerEmail: { in: emails }, customerName: { not: null } },
        orderBy: { createdAt: "desc" },
        select: { customerEmail: true, customerName: true },
      })
    : [];
  const nameOf = new Map<string, string>();
  for (const n of named) {
    if (n.customerName && !nameOf.has(n.customerEmail)) nameOf.set(n.customerEmail, n.customerName);
  }

  return {
    meta: { page, limit, total: everyone.length },
    data: groups.map((g) => ({
      email: g.customerEmail,
      name: nameOf.get(g.customerEmail) ?? null,
      orders: g._count._all,
      totalSpent: round2(g._sum.totalAmount ?? 0),
      lastOrderAt: g._max.createdAt,
    })),
  };
};

const CSV_ROW_LIMIT = 50000;

const csvCell = (value: string) => {
  // A cell that starts with = + - or @ can run as a formula when opened in a spreadsheet.
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Every buyer as CSV, for the client's mailing tool. */
const exportCustomersCsv = async () => {
  const groups = await prisma.order.groupBy({
    by: ["customerEmail"],
    where: { status: { in: PAID_STATES } },
    _count: { _all: true },
    _sum: { totalAmount: true },
    _max: { createdAt: true },
    orderBy: [{ _max: { createdAt: "desc" } }, { customerEmail: "asc" }],
    take: CSV_ROW_LIMIT,
  });
  const names = await prisma.order.findMany({
    where: { status: { in: PAID_STATES }, customerName: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { customerEmail: true, customerName: true },
    take: CSV_ROW_LIMIT,
  });
  const nameOf = new Map<string, string>();
  for (const n of names) {
    if (n.customerName && !nameOf.has(n.customerEmail)) nameOf.set(n.customerEmail, n.customerName);
  }

  const lines = [["Email", "Name", "Orders", "Total spent (USD)", "Last order"].map(csvCell).join(",")];
  for (const g of groups) {
    lines.push(
      [
        csvCell(g.customerEmail),
        csvCell(nameOf.get(g.customerEmail) ?? ""),
        String(g._count._all),
        String(round2(g._sum.totalAmount ?? 0)),
        csvCell(g._max.createdAt ? g._max.createdAt.toISOString() : ""),
      ].join(",")
    );
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
};
export const OrderAdminService = {
  getCustomers,
  exportCustomersCsv,
  getEmails,
  retryEmail,
  getOverview,
  getOrders,
  getOrderById,
  markLinksSent,
  markLinksSentBulk,
  markLinksNotSent,
  markRefunded,
  addOrderNote,
  getOrderEvents,
};
