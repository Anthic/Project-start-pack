import { OrderStatus, OutboxStatus, PaymentProvider } from "@prisma/client";
import prisma from "../../../shared/prisma";
import stripe from "../../../helpers/stripe/stripe";
import logger from "../../../utils/logger";
import { OrderService } from "./order.service";
import { PayPalService } from "./order.paypal.service";

const INTERVAL_MS = 5 * 60 * 1000;
const MIN_AGE_MS = 10 * 60 * 1000; 
const PENDING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const FAILED_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const ORPHAN_AGE_MS = 60 * 60 * 1000;
const PAYPAL_EXPIRE_MS = 4 * 60 * 60 * 1000;
const WEBHOOK_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const BATCH_SIZE = 50;

interface IReconcileOrder {
  id: string;
  provider: PaymentProvider | null;
  providerSessionId: string | null;
  createdAt: Date;
}

const reconcileOne = async (order: IReconcileOrder) => {
  if (!order.providerSessionId) return;

  if (order.provider === PaymentProvider.STRIPE) {
    const session = await stripe.checkout.sessions.retrieve(
      order.providerSessionId
    );

    if (session.payment_status === "paid") {
      logger.warn(`Reconcile: paid Stripe session found for order ${order.id}`);
      await OrderService.markOrderPaid(session);
    } else if (session.status === "expired") {
      await OrderService.markOrderClosed(session, OrderStatus.EXPIRED);
    }
    return;
  }

  if (order.provider === PaymentProvider.PAYPAL) {
    const ppStatus = await PayPalService.syncPayPalOrder(
      order.id,
      order.providerSessionId
    );

    const tooOld = Date.now() - order.createdAt.getTime() > PAYPAL_EXPIRE_MS;
    const stillOpen = ppStatus !== "COMPLETED" && ppStatus !== "APPROVED";

    if (ppStatus === "VOIDED" || (tooOld && stillOpen)) {
      await prisma.order.updateMany({
        where: { id: order.id, status: OrderStatus.PENDING },
        data: { status: OrderStatus.EXPIRED },
      });
      logger.info(`Reconcile: PayPal order ${order.id} marked EXPIRED`);
    }
  }
};

const cleanup = async () => {
  const now = Date.now();

  // Provider session toiri hoyni emon orphan order
  await prisma.order.updateMany({
    where: {
      status: OrderStatus.PENDING,
      providerSessionId: null,
      createdAt: { lt: new Date(now - ORPHAN_AGE_MS) },
    },
    data: { status: OrderStatus.EXPIRED },
  });

  await prisma.idempotencyKey.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });

  await prisma.webhookEvent.deleteMany({
    where: {
      processed: true,
      createdAt: { lt: new Date(now - WEBHOOK_RETENTION_MS) },
    },
  });
};

// Manual attention lagbe emon jinis gulo log e dekhabe
const raiseAlerts = async () => {
  const reviewCount = await prisma.order.count({
    where: { status: OrderStatus.REVIEW },
  });
  if (reviewCount > 0) {
    logger.error(`ALERT: ${reviewCount} order(s) in REVIEW state need manual check`);
  }

  const failedOutbox = await prisma.outboxEvent.count({
    where: { status: OutboxStatus.FAILED },
  });
  if (failedOutbox > 0) {
    logger.error(`ALERT: ${failedOutbox} outbox event(s) permanently FAILED`);
  }
};

let running = false;

const runReconcile = async () => {
  if (running) return;
  running = true;

  try {
    const now = Date.now();

    const orders = await prisma.order.findMany({
      where: {
        providerSessionId: { not: null },
        createdAt: { lt: new Date(now - MIN_AGE_MS) },
        OR: [
          {
            status: OrderStatus.PENDING,
            createdAt: { gt: new Date(now - PENDING_MAX_AGE_MS) },
          },
          {
            status: OrderStatus.FAILED,
            createdAt: { gt: new Date(now - FAILED_MAX_AGE_MS) },
          },
        ],
      },
      select: {
        id: true,
        provider: true,
        providerSessionId: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
      take: BATCH_SIZE,
    });

    for (const order of orders) {
      try {
        await reconcileOne(order);
      } catch (err: unknown) {
        logger.error(`Reconcile failed for order ${order.id}:`, err);
      }
    }

    await cleanup();
    await raiseAlerts();
  } finally {
    running = false;
  }
};

let timer: NodeJS.Timeout | null = null;
let firstRun: NodeJS.Timeout | null = null;

const startReconcileJob = () => {
  if (timer) return;

  firstRun = setTimeout(() => {
    runReconcile().catch((err) => logger.error("Reconcile error:", err));
  }, 30 * 1000);

  timer = setInterval(() => {
    runReconcile().catch((err) => logger.error("Reconcile error:", err));
  }, INTERVAL_MS);

  logger.info("Order reconciliation job started");
};

const stopReconcileJob = () => {
  if (timer) clearInterval(timer);
  if (firstRun) clearTimeout(firstRun);
  timer = null;
  firstRun = null;
};

export const OrderReconcile = {
  runReconcile,
  startReconcileJob,
  stopReconcileJob,
};