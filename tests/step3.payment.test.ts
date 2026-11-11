import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";
import prisma from "../src/shared/prisma";
import { DownloadService } from "../src/app/modules/Download/download.service";
import { DownloadController } from "../src/app/modules/Download/download.controller";
import { OutboxService, ORDER_CONFIRMATION } from "../src/app/modules/Outbox/outbox.service";
import { orderConfirmationTemplate } from "../src/helpers/email/orderConfirmation.template";
import { sendMail } from "../src/emails/sendMail";
import { OutboxStatus } from "@prisma/client";

// Mock dependencies
vi.mock("../src/shared/prisma", () => ({
  default: {
    downloadToken: {
      create: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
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

describe("Step 3: Download & Transactional Outbox Verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("DownloadService", () => {
    it("createTokensForOrderItems: generates 64-char hex tokens and hashes them for DB", async () => {
      const mockTx = {
        downloadToken: {
          create: vi.fn().mockResolvedValue({ id: "token_1" }),
        },
      } as any;

      const orderId = "order_123";
      const itemIds = ["item_a", "item_b"];

      const result = await DownloadService.createTokensForOrderItems(mockTx, orderId, itemIds);

      expect(result.size).toBe(2);
      expect(result.has("item_a")).toBe(true);
      expect(result.has("item_b")).toBe(true);

      const rawTokenA = result.get("item_a")!;
      expect(rawTokenA).toMatch(/^[a-f0-9]{64}$/);

      // Verify DB received SHA-256 hash, not raw token
      const expectedHash = crypto.createHash("sha256").update(rawTokenA).digest("hex");
      expect(mockTx.downloadToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            orderId,
            orderItemId: "item_a",
            tokenHash: expectedHash,
            downloadsLeft: 5,
          }),
        })
      );
    });

    it("redeemDownloadToken: rejects invalid token formats", async () => {
      await expect(DownloadService.redeemDownloadToken("invalid_token")).rejects.toThrow(
        "Invalid download link"
      );
    });

    it("redeemDownloadToken: throws 410 when token is expired or has 0 downloads left", async () => {
      const valid64Token = "a".repeat(64);
      (prisma.downloadToken.updateMany as any).mockResolvedValue({ count: 0 });

      await expect(DownloadService.redeemDownloadToken(valid64Token)).rejects.toThrow(
        "This download link is invalid, expired, or has no downloads left"
      );
    });

    it("redeemDownloadToken: decrements downloadsLeft and returns deliveryUrl on valid token", async () => {
      const valid64Token = "b".repeat(64);
      const expectedHash = crypto.createHash("sha256").update(valid64Token).digest("hex");

      (prisma.downloadToken.updateMany as any).mockResolvedValue({ count: 1 });
      (prisma.downloadToken.findUnique as any).mockResolvedValue({
        tokenHash: expectedHash,
        orderId: "order_123",
        orderItem: {
          deliveryUrl: "https://galexisspirit.com/downloads/401kf.html",
        },
      });

      const url = await DownloadService.redeemDownloadToken(valid64Token);
      expect(url).toBe("https://galexisspirit.com/downloads/401kf.html");
      expect(prisma.downloadToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tokenHash: expectedHash,
          }),
          data: { downloadsLeft: { decrement: 1 } },
        })
      );
    });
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
        downloadToken: {
          create: vi.fn().mockResolvedValue({}),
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

  describe("Download Controller", () => {
    it("DownloadController.download redirects with headers to deliveryUrl", async () => {
      const token = "d".repeat(64);
      (prisma.downloadToken.updateMany as any).mockResolvedValue({ count: 1 });
      (prisma.downloadToken.findUnique as any).mockResolvedValue({
        tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
        orderId: "ord_1",
        orderItem: { deliveryUrl: "https://galexisspirit.com/downloads/401kf.html" },
      });

      const req: any = { params: { token } };
      const headersSet: Record<string, string> = {};
      let redirectedStatus = 0;
      let redirectedUrl = "";

      const res: any = {
        setHeader: vi.fn((key: string, val: string) => {
          headersSet[key] = val;
        }),
        redirect: vi.fn((status: number, url: string) => {
          redirectedStatus = status;
          redirectedUrl = url;
        }),
      };
      const next = vi.fn();

      await DownloadController.download(req, res, next);

      expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
      expect(res.setHeader).toHaveBeenCalledWith("Referrer-Policy", "no-referrer");
      expect(redirectedStatus).toBe(302);
      expect(redirectedUrl).toBe("https://galexisspirit.com/downloads/401kf.html");
      expect(next).not.toHaveBeenCalled();
    });
  });
});
