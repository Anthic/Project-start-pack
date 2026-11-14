import { AlertSeverity, AlertType, OrderStatus, OutboxStatus, Prisma } from "@prisma/client";
import prisma from "../../../shared/prisma";
import { toCents } from "../../../utils/money";

export interface IFinding {
  type: AlertType;
  severity: AlertSeverity;
  /** Stable per problem: the same problem always upserts the same row. */
  dedupeKey: string;
  orderId?: string;
  message: string;
  meta?: Prisma.InputJsonValue;
}

export interface IAlertThresholds {
  linkOverdueHours: number;
  pendingStuckMinutes: number;
  noSalesDays: number;
}

export type Rule = (now: Date, t: IAlertThresholds) => Promise<IFinding[]>;

const HOUR = 3600_000;
const MIN = 60_000;
const DAY = 24 * HOUR;
const PER_RULE_LIMIT = 200;
const num = (o: { orderNumber: number | null; id: string }) => (o.orderNumber ? `#${o.orderNumber}` : o.id);

/** Paid orders whose links have not been sent for too long. */
const linkOverdue: Rule = async (now, t) => {
  const cutoff = new Date(now.getTime() - t.linkOverdueHours * HOUR);
  const rows = await prisma.order.findMany({
    where: { status: OrderStatus.PAID, paidAt: { lt: cutoff } },
    orderBy: { paidAt: "asc" },
    take: PER_RULE_LIMIT,
    select: { id: true, orderNumber: true, paidAt: true },
  });
  return rows.map((o) => {
    const waited = Math.floor((now.getTime() - (o.paidAt as Date).getTime()) / HOUR);
    return {
      type: AlertType.LINK_OVERDUE,
      severity: waited >= t.linkOverdueHours * 3 ? AlertSeverity.CRITICAL : AlertSeverity.WARNING,
      dedupeKey: `link:${o.id}`,
      orderId: o.id,
      message: `Order ${num(o)} has waited ${waited}h for its links`,
    };
  });
};

/** Orders stuck mid-payment or held for review. Plain abandoned carts (PENDING) are normal and ignored. */
const orderStuck: Rule = async (now, t) => {
  const cutoff = new Date(now.getTime() - t.pendingStuckMinutes * MIN);
  const rows = await prisma.order.findMany({
    where: { status: { in: [OrderStatus.PROCESSING, OrderStatus.REVIEW] }, updatedAt: { lt: cutoff } },
    orderBy: { updatedAt: "asc" },
    take: PER_RULE_LIMIT,
    select: { id: true, orderNumber: true, status: true },
  });
  return rows.map((o) => ({
    type: AlertType.ORDER_STUCK_PENDING,
    severity: AlertSeverity.WARNING,
    dedupeKey: `stuck:${o.id}`,
    orderId: o.id,
    message: `Order ${num(o)} has been ${o.status} for more than ${t.pendingStuckMinutes} minutes`,
  }));
};

/** Receipt emails that gave up after all retries. */
const emailFailed: Rule = async () => {
  const rows = await prisma.outboxEvent.findMany({
    where: { type: "ORDER_CONFIRMATION", status: OutboxStatus.FAILED },
    orderBy: { createdAt: "desc" },
    take: PER_RULE_LIMIT,
    select: { orderId: true },
  });
  return rows.map((e) => ({
    type: AlertType.EMAIL_FAILED,
    severity: AlertSeverity.WARNING,
    dedupeKey: `email:${e.orderId}`,
    orderId: e.orderId,
    message: `The receipt email for order ${e.orderId} could not be sent`,
  }));
};

/** Paid in the last 30 days but no payment record matches the order total. */
const paymentMismatch: Rule = async (now) => {
  const since = new Date(now.getTime() - 30 * DAY);
  const rows = await prisma.order.findMany({
    where: { status: { in: [OrderStatus.PAID, OrderStatus.FULFILLED] }, paidAt: { gte: since } },
    orderBy: { paidAt: "desc" },
    take: 1000,
    select: { id: true, orderNumber: true, totalAmount: true, payments: { select: { amount: true } } },
  });
  return rows
    .filter((o) => !o.payments.some((p) => toCents(p.amount) === toCents(o.totalAmount)))
    .slice(0, PER_RULE_LIMIT)
    .map((o) => ({
      type: AlertType.PAYMENT_MISMATCH,
      severity: AlertSeverity.CRITICAL,
      dedupeKey: `mismatch:${o.id}`,
      orderId: o.id,
      message: `Order ${num(o)}: no payment record matches the total of ${o.totalAmount.toFixed(2)}`,
    }));
};

/** Disputes are urgent. Refunds in the last 3 days are shown for information. */
const disputeOrRefund: Rule = async (now) => {
  const since = new Date(now.getTime() - 3 * DAY);
  const rows = await prisma.order.findMany({
    where: {
      OR: [{ status: OrderStatus.DISPUTED }, { status: OrderStatus.REFUNDED, updatedAt: { gte: since } }],
    },
    orderBy: { updatedAt: "desc" },
    take: PER_RULE_LIMIT,
    select: { id: true, orderNumber: true, status: true },
  });
  return rows.map((o) => ({
    type: AlertType.DISPUTE_OR_REFUND,
    severity: o.status === OrderStatus.DISPUTED ? AlertSeverity.CRITICAL : AlertSeverity.INFO,
    dedupeKey: `dispute:${o.id}`,
    orderId: o.id,
    message: `Order ${num(o)} is ${o.status}`,
  }));
};

/** Payment webhooks that arrived but were never processed. */
const webhookFailing: Rule = async (now) => {
  const cutoff = new Date(now.getTime() - 15 * MIN);
  const stuck = await prisma.webhookEvent.count({ where: { processed: false, createdAt: { lt: cutoff } } });
  if (stuck === 0) return [];
  return [
    {
      type: AlertType.WEBHOOK_FAILING,
      severity: AlertSeverity.CRITICAL,
      dedupeKey: "webhook:backlog",
      message: `${stuck} payment webhook${stuck === 1 ? "" : "s"} unprocessed for over 15 minutes`,
      meta: { count: stuck },
    },
  ];
};

/** Off by default (noSalesDays = 0). */
const noSales: Rule = async (now, t) => {
  if (t.noSalesDays <= 0) return [];
  const since = new Date(now.getTime() - t.noSalesDays * DAY);
  const count = await prisma.order.count({
    where: { status: { in: [OrderStatus.PAID, OrderStatus.FULFILLED] }, paidAt: { gte: since } },
  });
  if (count > 0) return [];
  return [
    {
      type: AlertType.NO_SALES,
      severity: AlertSeverity.WARNING,
      dedupeKey: "nosales",
      message: `No sales in the last ${t.noSalesDays} day${t.noSalesDays === 1 ? "" : "s"}`,
    },
  ];
};

export const RULES: { name: AlertType; run: Rule }[] = [
  { name: AlertType.LINK_OVERDUE, run: linkOverdue },
  { name: AlertType.ORDER_STUCK_PENDING, run: orderStuck },
  { name: AlertType.EMAIL_FAILED, run: emailFailed },
  { name: AlertType.PAYMENT_MISMATCH, run: paymentMismatch },
  { name: AlertType.DISPUTE_OR_REFUND, run: disputeOrRefund },
  { name: AlertType.WEBHOOK_FAILING, run: webhookFailing },
  { name: AlertType.NO_SALES, run: noSales },
];
