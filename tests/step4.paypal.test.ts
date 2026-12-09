import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "../src/shared/prisma";
import { PayPalService } from "../src/app/modules/Order/order.paypal.service";
import { OrderReconcile } from "../src/app/modules/Order/order.reconcile";
import { paypalOrdersController } from "../src/helpers/paypal/paypal";
import stripe from "../src/helpers/stripe/stripe";
import { OutboxService } from "../src/app/modules/Outbox/outbox.service";
import { OrderStatus, PaymentProvider, PaymentStatus } from "@prisma/client";

// Mock dependencies
vi.mock("../src/shared/prisma", () => {
  const mockTx = {
    order: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    payment: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  };

  return {
    default: {
      catalogItem: {
        findMany: vi.fn(),
      },
      order: {
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
      },
      payment: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
      },
      outboxEvent: {
        count: vi.fn(),
      },
      idempotencyKey: {
        deleteMany: vi.fn(),
      },
      webhookEvent: {
        deleteMany: vi.fn(),
      },
      $transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => cb(mockTx)),
    },
  };
});

vi.mock("../src/helpers/paypal/paypal", () => ({
  paypalOrdersController: {
    ordersCreate: vi.fn(),
    ordersCapture: vi.fn(),
    ordersGet: vi.fn(),
  },
}));

vi.mock("../src/helpers/stripe/stripe", () => ({
  default: {
    checkout: {
      sessions: {
        retrieve: vi.fn(),
      },
    },
  },
}));

vi.mock("../src/app/modules/Outbox/outbox.service", () => ({
  OutboxService: {
    enqueueOrderConfirmation: vi.fn().mockResolvedValue(undefined),
    triggerOutboxSoon: vi.fn(),
  },
}));

vi.mock("../src/config/redis", () => ({
  default: {
    set: vi.fn().mockResolvedValue("OK"),
    get: vi.fn(),
    del: vi.fn().mockResolvedValue(1),
    ping: vi.fn().mockResolvedValue("PONG"),
    quit: vi.fn().mockResolvedValue("OK"),
  },
}));

describe("Step 4 & 5: PayPal Service & Order Reconciliation Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.PAYPAL_CLIENT_ID = "mock_client_id";
    process.env.PAYPAL_CLIENT_SECRET = "mock_client_secret";
  });

  describe("PayPalService.createPayPalOrder", () => {
    it("validates cart items from DB, calculates cents, and calls PayPal API", async () => {
      (prisma.catalogItem.findMany as any).mockResolvedValue([
        {
          id: "item_1",
          title: "Seminar 401",
          subtitle: "Future Self",
          slug: "401kf",
          price: 50.0,
          isPublished: true,
          buyUrl: "https://galexisspirit.com/downloads/401kf.html",
        },
      ]);

      (prisma.order.create as any).mockResolvedValue({
        id: "ord_pp_100",
        totalAmount: 50.0,
        currency: "USD",
        status: OrderStatus.PENDING,
      });

      (paypalOrdersController.ordersCreate as any).mockResolvedValue({
        result: {
          id: "PAYPAL_ORDER_789",
        },
      });

      (prisma.order.update as any).mockResolvedValue({});

      const result = await PayPalService.createPayPalOrder({
        customerEmail: "customer@example.com",
        customerName: "John Doe",
        items: [{ catalogItemId: "item_1", quantity: 1 }],
      });

      expect(result.orderId).toBe("ord_pp_100");
      expect(result.paypalOrderId).toBe("PAYPAL_ORDER_789");

      // Verify idempotency header passed to PayPal
      expect(paypalOrdersController.ordersCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          paypalRequestId: "paypal_create_ord_pp_100",
          body: expect.objectContaining({
            intent: "CAPTURE",
            purchaseUnits: expect.arrayContaining([
              expect.objectContaining({
                customId: "ord_pp_100",
                referenceId: "ord_pp_100",
                amount: expect.objectContaining({
                  value: "50.00",
                }),
              }),
            ]),
          }),
        })
      );

      // Verify providerSessionId was saved
      expect(prisma.order.update).toHaveBeenCalledWith({
        where: { id: "ord_pp_100" },
        data: { providerSessionId: "PAYPAL_ORDER_789" },
      });
    });

    it("rejects when cart item price is invalid or missing in DB", async () => {
      (prisma.catalogItem.findMany as any).mockResolvedValue([]);

      await expect(
        PayPalService.createPayPalOrder({
          customerEmail: "customer@example.com",
          items: [{ catalogItemId: "non_existent_item", quantity: 1 }],
        })
      ).rejects.toThrow("no longer available");
    });
  });

  describe("PayPalService.capturePayPalOrder", () => {
    it("captures order, records payment, marks PAID, and triggers Outbox", async () => {
      const orderId = "ord_pp_200";
      const paypalOrderId = "PP_SESS_555";

      (prisma.order.findUnique as any).mockImplementation((args: any) => {
        if (args.where.id === orderId && !args.select) {
          return Promise.resolve({
            id: orderId,
            totalAmount: 100.0,
            currency: "USD",
            status: OrderStatus.PENDING,
            provider: PaymentProvider.PAYPAL,
            providerSessionId: paypalOrderId,
          });
        }
        if (args.where.id === orderId && args.select?.status) {
          return Promise.resolve({ status: OrderStatus.PAID });
        }
        return Promise.resolve(null);
      });

      (paypalOrdersController.ordersCapture as any).mockResolvedValue({
        result: {
          id: paypalOrderId,
          status: "COMPLETED",
          purchaseUnits: [
            {
              customId: orderId,
              payments: {
                captures: [
                  {
                    id: "CAPTURE_999",
                    status: "COMPLETED",
                    amount: { value: "100.00", currencyCode: "USD" },
                  },
                ],
              },
            },
          ],
        },
      });

      // Mock transaction client methods
      const mockTx = {
        order: {
          findUnique: vi.fn().mockResolvedValue({
            id: orderId,
            totalAmount: 100.0,
            currency: "USD",
            status: OrderStatus.PENDING,
            provider: PaymentProvider.PAYPAL,
            providerSessionId: paypalOrderId,
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        payment: {
          findUnique: vi.fn().mockResolvedValue(null),
          upsert: vi.fn().mockResolvedValue({}),
        },
        orderEvent: { create: vi.fn() },
      };

      (prisma.$transaction as any).mockImplementation((cb: any) => cb(mockTx));

      const result = await PayPalService.capturePayPalOrder({
        orderId,
        paypalOrderId,
      });

      expect(result.status).toBe(OrderStatus.PAID);
      expect(paypalOrdersController.ordersCapture).toHaveBeenCalledWith(
        expect.objectContaining({
          id: paypalOrderId,
          paypalRequestId: `paypal_capture_${orderId}`,
        })
      );

      // Verify payment was recorded in DB
      expect(mockTx.payment.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { providerPaymentId: "CAPTURE_999" },
          create: expect.objectContaining({
            orderId,
            provider: PaymentProvider.PAYPAL,
            providerPaymentId: "CAPTURE_999",
            amount: 100.0,
            status: PaymentStatus.COMPLETED,
          }),
        })
      );

      // Verify Outbox email was enqueued
      expect(OutboxService.enqueueOrderConfirmation).toHaveBeenCalledWith(mockTx, orderId);
      expect(OutboxService.triggerOutboxSoon).toHaveBeenCalled();
    });

    it("returns early if order is already PAID (Idempotent)", async () => {
      (prisma.order.findUnique as any).mockResolvedValue({
        id: "ord_already_paid",
        status: OrderStatus.PAID,
        provider: PaymentProvider.PAYPAL,
        providerSessionId: "PP_111",
      });

      const result = await PayPalService.capturePayPalOrder({
        orderId: "ord_already_paid",
        paypalOrderId: "PP_111",
      });

      expect(result.status).toBe(OrderStatus.PAID);
      expect(paypalOrdersController.ordersCapture).not.toHaveBeenCalled();
    });
  });

  describe("OrderReconcile", () => {
    it("reconciles stuck Stripe orders if session is paid in Stripe API", async () => {
      const stuckOrder = {
        id: "ord_stuck_stripe",
        provider: PaymentProvider.STRIPE,
        providerSessionId: "cs_test_stuck_123",
        createdAt: new Date(Date.now() - 15 * 60 * 1000), // 15 mins ago
      };

      (prisma.order.findMany as any).mockResolvedValue([stuckOrder]);
      (stripe.checkout.sessions.retrieve as any).mockResolvedValue({
        id: "cs_test_stuck_123",
        payment_status: "paid",
        amount_total: 5000,
        currency: "usd",
        metadata: { orderId: "ord_stuck_stripe" },
      });

      (prisma.order.count as any).mockResolvedValue(0);
      (prisma.outboxEvent.count as any).mockResolvedValue(0);
      (prisma.order.updateMany as any).mockResolvedValue({ count: 0 });
      (prisma.idempotencyKey.deleteMany as any).mockResolvedValue({ count: 0 });
      (prisma.webhookEvent.deleteMany as any).mockResolvedValue({ count: 0 });

      // Run reconciliation
      await OrderReconcile.runReconcile();

      expect(stripe.checkout.sessions.retrieve).toHaveBeenCalledWith("cs_test_stuck_123");
    });
  });
});

