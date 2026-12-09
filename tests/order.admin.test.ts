import { describe, it, expect, vi, beforeEach } from "vitest";
import { OrderStatus } from "@prisma/client";

vi.mock("../src/shared/prisma", () => {
  const tx = {
    order: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    orderEvent: { create: vi.fn() },
  };
  return {
    default: {
      $transaction: vi.fn(async (fn: any) => fn(tx)),
      order: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
      __tx: tx,
    },
  };
});

import prisma from "../src/shared/prisma";
import { OrderAdminService } from "../src/app/modules/Order/order.admin.service";

const tx = (prisma as any).__tx;

describe("Admin orders: marking that the links were emailed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("moves a PAID order to FULFILLED and writes an audit entry", async () => {
    tx.order.updateMany.mockResolvedValue({ count: 1 });
    (prisma.order.findUnique as any).mockResolvedValue({
      id: "ord_1",
      status: OrderStatus.FULFILLED,
    });

    const order = await OrderAdminService.markLinksSent("ord_1", "admin_1");

    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: "ord_1", status: OrderStatus.PAID },
      data: {
        status: OrderStatus.FULFILLED,
        fulfilledAt: expect.any(Date),
        fulfilledById: "admin_1",
        fulfillmentNote: null,
      },
    });
    expect(tx.orderEvent.create).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: { userId: "admin_1", action: "ORDER_LINKS_SENT", details: "order=ord_1" },
    });
    expect(order.status).toBe(OrderStatus.FULFILLED);
  });

  it("does nothing (and writes no audit entry) when it is already FULFILLED", async () => {
    tx.order.updateMany.mockResolvedValue({ count: 0 });
    (prisma.order.findUnique as any).mockResolvedValue({
      id: "ord_1",
      status: OrderStatus.FULFILLED,
    });

    const order = await OrderAdminService.markLinksSent("ord_1", "admin_1");

    expect(tx.auditLog.create).not.toHaveBeenCalled();
    expect(order.status).toBe(OrderStatus.FULFILLED);
  });

  it("refuses an order that was never paid", async () => {
    tx.order.updateMany.mockResolvedValue({ count: 0 });
    (prisma.order.findUnique as any).mockResolvedValue({
      id: "ord_1",
      status: OrderStatus.PENDING,
    });

    await expect(
      OrderAdminService.markLinksSent("ord_1", "admin_1")
    ).rejects.toThrow("cannot be changed");
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown order", async () => {
    tx.order.updateMany.mockResolvedValue({ count: 0 });
    (prisma.order.findUnique as any).mockResolvedValue(null);

    await expect(
      OrderAdminService.markLinksSent("missing", "admin_1")
    ).rejects.toThrow("Order not found");
  });

  it("finds an order by its number typed with a comma", async () => {
    (prisma.order.findMany as any).mockResolvedValue([]);
    (prisma.order.count as any).mockResolvedValue(0);

    await OrderAdminService.getOrders({ searchTerm: "10,001" }, { page: 1, limit: 20 });

    const query = (prisma.order.findMany as any).mock.calls[0][0];
    expect(query.where.AND[0].OR).toContainEqual({ orderNumber: 10001 });
  });
});
