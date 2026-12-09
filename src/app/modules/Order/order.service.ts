import { OrderEventType, OrderStatus, PaymentProvider, PaymentStatus, Prisma } from "@prisma/client";
import {
  ICheckoutSessionResponse,
  ICreateCheckoutSessionPayload,
} from "./order.interface";
import config from "../../../config";
import ApiError from "../../../errors/ApiErrors";
import httpStatus from "http-status";
import prisma from "../../../shared/prisma";
import Stripe from "stripe";
import stripe from "../../../helpers/stripe/stripe";
import logger from "../../../utils/logger";
import { CURRENCY, fromCents, toCents } from "../../../utils/money";
import { OutboxService } from "../Outbox/outbox.service";
import { PAYABLE_STATES } from "./order.constants";
import { buyerOrderFields, recordBuyerExtras } from "./order.buyer";
import { recordOrderEvent } from "./order.events";
import { displayNameWithNumber, priceCart } from "./order.pricing";

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

// const PAYABLE_STATES: OrderStatus[] = [
//   OrderStatus.PENDING,
//   OrderStatus.PROCESSING,
//   OrderStatus.FAILED,
//   OrderStatus.EXPIRED,
// ];

const createStripeCheckoutSession = async (
  payload: ICreateCheckoutSessionPayload,
  userId?: string
): Promise<ICheckoutSessionResponse> => {
  const { customerEmail, items } = payload;
  if (!config.stripe.stripe_secret_key) {
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Stripe secret key is not configured"
    );
  }
  // Names, numbers and prices come from the database, never from the browser.
  const { lines, totalCents, orderItemsData } = await priceCart(items);

  const lineItemsForStripe: Stripe.Checkout.SessionCreateParams.LineItem[] =
    lines.map(({ catalogItem, quantity, unitCents }) => ({
      price_data: {
        currency: CURRENCY.toLowerCase(),
        product_data: {
          name: displayNameWithNumber(catalogItem),
          description: catalogItem.subtitle || undefined,
        },
        unit_amount: unitCents,
      },
      quantity,
    }));

  const totalAmount = fromCents(totalCents);
  const order = await prisma.order.create({
    data: {
      userId: userId || null,
      ...buyerOrderFields(payload),
      status: OrderStatus.PENDING,
      totalAmount,
      currency: CURRENCY,
      provider: PaymentProvider.STRIPE,
      items: { create: orderItemsData },
    },
  });
  await recordBuyerExtras(payload, userId);
  const frontendUrl = config.url.frontend_url || "http://localhost:3000";
  const expiresAtUnix = Math.floor(Date.now() / 1000) + 35 * 60;

  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create(
      {
        payment_method_types: ["card"],
        line_items: lineItemsForStripe,
        mode: "payment",
        customer_email: customerEmail,
        client_reference_id: order.id,
        expires_at: expiresAtUnix,
        metadata: { orderId: order.id },
        success_url: `${frontendUrl}/cart/success?session_id={CHECKOUT_SESSION_ID}&order_id=${order.id}`,
        cancel_url: `${frontendUrl}/cart?canceled=true&order_id=${order.id}`,
      },
      { idempotencyKey: `stripe_sess_order_${order.id}` }
    );
  } catch (stripeError: unknown) {
    await prisma.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.FAILED },
    });
    logger.error(`Stripe session creation failed for order ${order.id}:`, stripeError);
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Failed to initiate payment gateway"
    );
  }

  if (!session.url) {
    await prisma.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.FAILED, providerSessionId: session.id },
    });
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Failed to generate checkout URL"
    );
  }

  // 5. providerSessionId save
  await prisma.order.update({
    where: { id: order.id },
    data: { providerSessionId: session.id },
  });

  logger.info(`Checkout session ${session.id} created for order ${order.id}`);

  return { orderId: order.id, checkoutUrl: session.url };
};

const handleStripeWebhook = async (event: Stripe.Event): Promise<void> => {
  // 1. Dedupe + crash recovery
  try {
    await prisma.webhookEvent.create({
      data: {
        provider: PaymentProvider.STRIPE,
        eventId: event.id,
        eventType: event.type,
        payload: event as unknown as Prisma.InputJsonValue,
      },
    });
  } catch (err: unknown) {
    if (!isUniqueViolation(err)) throw err;

    const existing = await prisma.webhookEvent.findFirst({
      where: { provider: PaymentProvider.STRIPE, eventId: event.id },
    });

    if (existing?.processed) {
      logger.warn(`Duplicate Stripe webhook skipped: ${event.id}`);
      return;
    }
    // processed = false hole abar process hobe
  }

  // 2. Event handling
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await markOrderPaid(event.data.object as Stripe.Checkout.Session);
      break;

    case "checkout.session.async_payment_failed":
      await markOrderClosed(
        event.data.object as Stripe.Checkout.Session,
        OrderStatus.FAILED
      );
      break;

    case "checkout.session.expired":
      await markOrderClosed(
        event.data.object as Stripe.Checkout.Session,
        OrderStatus.EXPIRED
      );
      break;

    default:
      break;
  }

  // 3. Processed mark
  await prisma.webhookEvent.updateMany({
    where: { provider: PaymentProvider.STRIPE, eventId: event.id },
    data: { processed: true, processedAt: new Date() },
  });
};

const markOrderPaid = async (session: Stripe.Checkout.Session) => {
  if (session.payment_status !== "paid") return;

  const orderId = session.metadata?.orderId || session.client_reference_id;
  if (!orderId) {
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      `No orderId in Stripe session ${session.id}`
    );
  }

  const becamePaid = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) {
      throw new ApiError(
        httpStatus.INTERNAL_SERVER_ERROR,
        `Order ${orderId} not found for session ${session.id}`
      );
    }

    const expectedCents = toCents(order.totalAmount);
    const paymentRef = (session.payment_intent as string) || session.id;
    const mismatch =
      session.amount_total !== expectedCents ||
      session.currency?.toUpperCase() !== order.currency;

    await tx.payment.upsert({
      where: { providerPaymentId: paymentRef },
      update: { status: PaymentStatus.COMPLETED },
      create: {
        orderId,
        provider: PaymentProvider.STRIPE,
        providerPaymentId: paymentRef,
        amount: fromCents(session.amount_total ?? 0),
        currency: (session.currency ?? "usd").toUpperCase(),
        status: PaymentStatus.COMPLETED,
        rawPayload: session as unknown as Prisma.InputJsonValue,
      },
    });

    if (mismatch) {
      await tx.order.updateMany({
        where: { id: orderId, status: { in: PAYABLE_STATES } },
        data: { status: OrderStatus.REVIEW },
      });
      logger.error(
        `PAYMENT MISMATCH order=${orderId} session=${session.id} expected=${expectedCents} ${order.currency} got=${session.amount_total} ${session.currency}`
      );
      return false;
    }

    const updated = await tx.order.updateMany({
      where: { id: orderId, status: { in: PAYABLE_STATES } },
      data: { status: OrderStatus.PAID, paidAt: new Date() },
    });

    if (updated.count === 1) {
      logger.info(`Order ${orderId} transitioned to PAID`);
      await recordOrderEvent(tx, orderId, OrderEventType.PAID);
      // PAID + token + outbox, shob ek transaction e
      await OutboxService.enqueueOrderConfirmation(tx, orderId);
      return true;
    }

    if (order.status !== OrderStatus.PAID) {
      logger.error(
        `Payment received but order ${orderId} is in state ${order.status}. Manual check needed.`
      );
    }
    return false;
  });

  if (becamePaid) {
    OutboxService.triggerOutboxSoon();
  }
};

const markOrderClosed = async (session: Stripe.Checkout.Session, status: OrderStatus) => {
  const orderId = session.metadata?.orderId || session.client_reference_id;
  if (!orderId) return;

  await prisma.order.updateMany({
    where: { id: orderId, status: OrderStatus.PENDING },
    data: { status },
  });
  logger.info(`Order ${orderId} marked as ${status}`);
};

const maskEmail = (email: string) => {
  const [name, domain] = email.split("@");
  if (!domain || !name) return email;
  const maskedName =
    name.length <= 2
      ? `${name[0]}*`
      : `${name[0]}${"*".repeat(name.length - 2)}${name[name.length - 1]}`;
  return `${maskedName}@${domain}`;
};

const getOrderStatus = async (orderId: string, sessionId?: string) => {
  let order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      provider: true,
      providerSessionId: true,
      totalAmount: true,
      currency: true,
      customerEmail: true,
      paidAt: true,
      items: {
        select: {
          itemTitle: true,
          itemNumber: true,
          quantity: true,
          unitPrice: true,
        },
      },
    },
  });

  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, "Order not found");
  }

  // Automatic sync for Stripe in local dev or if webhook has not reached yet
  if (
    order.status === OrderStatus.PENDING &&
    order.provider === PaymentProvider.STRIPE
  ) {
    const lookupSessionId = sessionId || order.providerSessionId;
    if (lookupSessionId) {
      try {
        const stripeSession =
          await stripe.checkout.sessions.retrieve(lookupSessionId);
        if (stripeSession && stripeSession.payment_status === "paid") {
          await markOrderPaid(stripeSession);

          order = await prisma.order.findUnique({
            where: { id: orderId },
            select: {
              id: true,
              orderNumber: true,
              status: true,
              provider: true,
              providerSessionId: true,
              totalAmount: true,
              currency: true,
              customerEmail: true,
              paidAt: true,
              items: {
                select: {
                  itemTitle: true,
                  itemNumber: true,
                  quantity: true,
                  unitPrice: true,
                },
              },
            },
          });
        }
      } catch (stripeErr) {
        logger.warn(
          `Stripe session verification error for order ${orderId}:`,
          stripeErr
        );
      }
    }
  }

  return {
    id: order!.id,
    orderNumber: order!.orderNumber,
    status: order!.status,
    totalAmount: order!.totalAmount,
    currency: order!.currency,
    customerEmail: maskEmail(order!.customerEmail),
    paidAt: order!.paidAt,
    items: order!.items,
  };
};

// Paid orders of one account, newest first. Unpaid or abandoned checkouts are left out, and the
// delivery links are never included: the client emails those to the buyer.
const getMyOrders = async (userId: string) => {
  return prisma.order.findMany({
    where: {
      userId,
      status: { in: [OrderStatus.PAID, OrderStatus.FULFILLED, OrderStatus.REFUNDED] },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
    select: {
      id: true,
      orderNumber: true,
      status: true,
      totalAmount: true,
      currency: true,
      createdAt: true,
      fulfilledAt: true,
      items: { select: { id: true, itemTitle: true, quantity: true } },
    },
  });
};

export const OrderService = {
  getMyOrders,
  createStripeCheckoutSession,
  handleStripeWebhook,
  markOrderPaid,
  markOrderClosed,
  getOrderStatus,
};