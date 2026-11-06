import { OutboxEvent, OutboxStatus, Prisma } from "@prisma/client";
import prisma from "../../../shared/prisma";
import logger from "../../../utils/logger";

import { orderConfirmationTemplate } from "../../../helpers/email/orderConfirmation.template";
import { DownloadService } from "../Download/download.service";
import { sendMail } from "../../../emails/sendMail";

export const ORDER_CONFIRMATION = "ORDER_CONFIRMATION";

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 10;
const POLL_INTERVAL_MS = 15 * 1000;
const LOCK_TIMEOUT_MS = 5 * 60 * 1000;

interface IOrderConfirmationPayload {
  orderId: string;
  orderNumber?: number | string | null;
  customerEmail: string;
  customerName: string | null;
  totalAmount: number;
  currency: string;
  items: {
    title: string;
    itemNumber?: string | null;
    quantity: number;
    unitPrice?: number;
    token: string;
  }[];
}

/**
 * markOrderPaid er transaction er bhitore call hobe.
 * Token + outbox row, order PAID er sathe ek-i transaction e save hoy.
 * @@unique([orderId, type]) er karone 2 bar email queue hobe na.
 */
const enqueueOrderConfirmation = async (
  tx: Prisma.TransactionClient,
  orderId: string
) => {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { items: true },
  });

  if (!order) {
    throw new Error(`Order ${orderId} not found while enqueueing email`);
  }

  const tokens = await DownloadService.createTokensForOrderItems(
    tx,
    order.id,
    order.items.map((item) => item.id)
  );

  const payload: IOrderConfirmationPayload = {
    orderId: order.id,
    orderNumber: (order as any).orderNumber || 10001,
    customerEmail: order.customerEmail,
    customerName: order.customerName,
    totalAmount: order.totalAmount,
    currency: order.currency,
    items: order.items.map((item) => ({
      title: item.itemTitle,
      itemNumber: item.itemNumber,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      token: tokens.get(item.id) ?? "",
    })),
  };

  await tx.outboxEvent.create({
    data: {
      type: ORDER_CONFIRMATION,
      orderId: order.id,
      payload: payload as unknown as Prisma.InputJsonValue,
    },
  });
};

const sendOrderConfirmation = async (payload: IOrderConfirmationPayload) => {
  const html = orderConfirmationTemplate({
    orderId: payload.orderId,
    orderNumber: payload.orderNumber,
    customerName: payload.customerName,
    totalAmount: payload.totalAmount,
    currency: payload.currency,
    items: payload.items.map((item) => ({
      title: item.title,
      itemNumber: item.itemNumber,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    })),
  });

  await sendMail({
    to: payload.customerEmail,
    subject: "Purchase receipt - Daniel the Healer",
    html,
  });
};

const dispatch = async (event: OutboxEvent) => {
  try {
    if (event.type === ORDER_CONFIRMATION) {
      await sendOrderConfirmation(
        event.payload as unknown as IOrderConfirmationPayload
      );
    } else {
      throw new Error(`Unknown outbox event type: ${event.type}`);
    }

    await prisma.outboxEvent.update({
      where: { id: event.id },
      data: {
        status: OutboxStatus.SENT,
        sentAt: new Date(),
        lockedAt: null,
        lastError: null,
        payload: { redacted: true }, // raw token DB te rakhbo na
      },
    });

    logger.info(`Outbox ${event.type} sent for order ${event.orderId}`);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    const attempts = event.attempts + 1;

    if (attempts >= MAX_ATTEMPTS) {
      await prisma.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: OutboxStatus.FAILED,
          attempts,
          lockedAt: null,
          lastError: message,
        },
      });
      logger.error(
        `OUTBOX FAILED permanently: type=${event.type} order=${event.orderId} error=${message}`
      );
      return;
    }

    const backoffMs = Math.min(2 ** attempts * 30 * 1000, 60 * 60 * 1000);

    await prisma.outboxEvent.update({
      where: { id: event.id },
      data: {
        status: OutboxStatus.PENDING,
        attempts,
        lockedAt: null,
        lastError: message,
        nextRetryAt: new Date(Date.now() + backoffMs),
      },
    });
    logger.warn(
      `Outbox retry #${attempts} scheduled: order=${event.orderId} error=${message}`
    );
  }
};

let running = false;

const processOutbox = async () => {
  if (running) return;
  running = true;

  try {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - LOCK_TIMEOUT_MS);

    const candidates = await prisma.outboxEvent.findMany({
      where: {
        OR: [
          { status: OutboxStatus.PENDING, nextRetryAt: { lte: now } },
          { status: OutboxStatus.PROCESSING, lockedAt: { lt: staleBefore } },
        ],
      },
      orderBy: { createdAt: "asc" },
      take: BATCH_SIZE,
    });

    for (const event of candidates) {
      // Claim: ek-i instance process korbe
      const claimed = await prisma.outboxEvent.updateMany({
        where: {
          id: event.id,
          OR: [
            { status: OutboxStatus.PENDING },
            { status: OutboxStatus.PROCESSING, lockedAt: { lt: staleBefore } },
          ],
        },
        data: { status: OutboxStatus.PROCESSING, lockedAt: new Date() },
      });

      if (claimed.count === 0) continue;

      await dispatch(event);
    }
  } finally {
    running = false;
  }
};

/** Order PAID howar sathe sathe try kori, poller to ache-i */
const triggerOutboxSoon = () => {
  setImmediate(() => {
    processOutbox().catch((err) =>
      logger.error("Outbox trigger error:", err)
    );
  });
};

let timer: NodeJS.Timeout | null = null;

const startOutboxWorker = () => {
  if (timer) return;
  timer = setInterval(() => {
    processOutbox().catch((err) => logger.error("Outbox worker error:", err));
  }, POLL_INTERVAL_MS);
  logger.info("Outbox worker started");
};

const stopOutboxWorker = () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
};

export const OutboxService = {
  enqueueOrderConfirmation,
  processOutbox,
  triggerOutboxSoon,
  startOutboxWorker,
  stopOutboxWorker,
};