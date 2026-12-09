import { describe, it, expect, vi, beforeEach } from "vitest";
import prisma from "../src/shared/prisma";
import { OutboxService, ORDER_CONFIRMATION } from "../src/app/modules/Outbox/outbox.service";
import { orderConfirmationTemplate } from "../src/helpers/email/orderConfirmation.template";
import { sendMail } from "../src/emails/sendMail";
import { OutboxStatus } from "@prisma/client";

// Mock dependencies
vi.mock("../src/shared/prisma", () => ({
  default: {
    order: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    outboxEvent: {
      create: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("../src/emails/sendMail", () => ({
  sendMail: vi.fn().mockResolvedValue(undefined),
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

describe("Step 3: Transactional Outbox Verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("orderConfirmation.template", () => {
    it("renders safe HTML and escapes dangerous scripts", () => {
      const html = orderConfirmationTemplate({
        orderId: "order_test_999",
        orderNumber: 10001,
        customerName: '<script>alert("xss")</script>',
        totalAmount: 197.0,
        currency: "USD",
        items: [
          {
            title: "<b>Seminar 1</b>",
            quantity: 1,
            unitPrice: 197.0,
          },
        ],
      });

      expect(html).not.toContain('<script>alert("xss")</script>');
      expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
      expect(html).toContain("&lt;b&gt;Seminar 1&lt;/b&gt;");
      expect(html).toContain("197.00");
      expect(html).toContain("10,001");
      expect(html).toContain("https://danielthehealer.setmore.com");
    });
  });

  describe("OutboxService", () => {
    it("enqueueOrderConfirmation: creates outbox row inside the transaction", async () => {
      const mockTx = {
        order: {
          findUnique: vi.fn().mockResolvedValue({
            id: "ord_1",
            customerEmail: "user@example.com",
            customerName: "Jane Doe",
            totalAmount: 95.0,
            currency: "USD",
            items: [{ id: "item_1", itemTitle: "Part 1", quantity: 1 }],
          }),
        },
        outboxEvent: {
          create: vi.fn().mockResolvedValue({ id: "outbox_1" }),
        },
      } as any;

      await OutboxService.enqueueOrderConfirmation(mockTx, "ord_1");

      expect(mockTx.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: ORDER_CONFIRMATION,
            orderId: "ord_1",
            payload: expect.objectContaining({
              customerEmail: "user@example.com",
            }),
          }),
        })
      );
    });

    it("processOutbox: claims event, sends email, and marks it SENT", async () => {
      const event = {
        id: "evt_1",
        type: ORDER_CONFIRMATION,
        orderId: "ord_1",
        status: OutboxStatus.PENDING,
        attempts: 0,
        payload: {
          orderId: "ord_1",
          customerEmail: "user@example.com",
          customerName: "Jane Doe",
          totalAmount: 95.0,
          currency: "USD",
          items: [{ title: "Part 1", itemNumber: "401", quantity: 1 }],
        },
      };

      (prisma.outboxEvent.findMany as any).mockResolvedValue([event]);
      (prisma.outboxEvent.updateMany as any).mockResolvedValue({ count: 1 });
      (prisma.outboxEvent.update as any).mockResolvedValue({});

      await OutboxService.processOutbox();

      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: "user@example.com",
          subject: "Purchase receipt - Galexis",
          bcc: "daniel@danielthehealer.com",
        })
      );

      // The receipt carries no download token any more, so the payload is kept
      // (it lets the receipt be sent again later).
      expect(prisma.outboxEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "evt_1" },
          data: expect.objectContaining({
            status: OutboxStatus.SENT,
          }),
        })
      );
      const updateArgs = (prisma.outboxEvent.update as any).mock.calls.at(-1)[0];
      expect(updateArgs.data.payload).toBeUndefined();
    });
  });
});
