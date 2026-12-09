import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/shared/prisma", () => ({
  default: {
    order: { findMany: vi.fn(), count: vi.fn() },
    outboxEvent: { findMany: vi.fn() },
    webhookEvent: { count: vi.fn() },
  },
}));

import prisma from "../src/shared/prisma";
import { RULES } from "../src/app/modules/Alert/alert.rules";

const db = prisma as any;
const NOW = new Date("2026-03-10T12:00:00Z");
const T = { linkOverdueHours: 12, pendingStuckMinutes: 30, noSalesDays: 0 };
const rule = (name: string) => RULES.find((r) => r.name === name)!.run;

beforeEach(() => vi.clearAllMocks());

describe("alert rules", () => {
  it("flags a paid order waiting past the limit, and escalates at three times the limit", async () => {
    db.order.findMany.mockResolvedValue([
      { id: "a", orderNumber: 10001, paidAt: new Date(NOW.getTime() - 14 * 3600_000) },
      { id: "b", orderNumber: 10002, paidAt: new Date(NOW.getTime() - 40 * 3600_000) },
    ]);
    const found = await rule("LINK_OVERDUE")(NOW, T);
    expect(found.map((f) => [f.dedupeKey, f.severity])).toEqual([
      ["link:a", "WARNING"],
      ["link:b", "CRITICAL"],
    ]);
    expect(db.order.findMany.mock.calls[0][0].where.paidAt.lt).toEqual(new Date("2026-03-10T00:00:00.000Z"));
  });

  it("only reports a payment mismatch when no payment equals the total in cents", async () => {
    db.order.findMany.mockResolvedValue([
      { id: "ok", orderNumber: 1, totalAmount: 19.99, payments: [{ amount: 19.99 }] },
      { id: "bad", orderNumber: 2, totalAmount: 19.99, payments: [{ amount: 9.99 }] },
      { id: "none", orderNumber: 3, totalAmount: 5, payments: [] },
    ]);
    const found = await rule("PAYMENT_MISMATCH")(NOW, T);
    expect(found.map((f) => f.orderId)).toEqual(["bad", "none"]);
  });

  it("reports a webhook backlog as one alert, and nothing when it is empty", async () => {
    db.webhookEvent.count.mockResolvedValueOnce(3).mockResolvedValueOnce(0);
    const first = await rule("WEBHOOK_FAILING")(NOW, T);
    expect(first).toHaveLength(1);
    expect(first[0].dedupeKey).toBe("webhook:backlog");
    expect(await rule("WEBHOOK_FAILING")(NOW, T)).toEqual([]);
  });

  it("keeps the no-sales rule off unless a number of days is set", async () => {
    expect(await rule("NO_SALES")(NOW, T)).toEqual([]);
    expect(db.order.count).not.toHaveBeenCalled();
    db.order.count.mockResolvedValue(0);
    const found = await rule("NO_SALES")(NOW, { ...T, noSalesDays: 2 });
    expect(found[0].dedupeKey).toBe("nosales");
  });
});
