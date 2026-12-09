import httpStatus from "http-status";
import {
  CheckoutPaymentIntent,
  type Order as PayPalOrder,
} from "@paypal/paypal-server-sdk";
import {
  OrderEventType,
  OrderStatus,
  PaymentProvider,
  PaymentStatus,
  Prisma,
} from "@prisma/client";
import config from "../../../config";
import ApiError from "../../../errors/ApiErrors";
import prisma from "../../../shared/prisma";
import logger from "../../../utils/logger";
import { CURRENCY, fromCents, toCents } from "../../../utils/money";
import { paypalOrdersController } from "../../../helpers/paypal/paypal";
import { OutboxService } from "../Outbox/outbox.service";
import { PAYABLE_STATES } from "./order.constants";
import { buyerOrderFields, recordBuyerExtras } from "./order.buyer";
import { recordOrderEvent } from "./order.events";
import { displayNameWithNumber, priceCart } from "./order.pricing";
import {
  ICapturePayPalOrderPayload,
  ICreateCheckoutSessionPayload,
  ICreatePayPalOrderResponse,
} from "./order.interface";

interface IPayPalLineItem {
  name: string;
  description?: string;
  sku?: string;
  unitAmount: { currencyCode: string; value: string };
  quantity: string;
}

interface IPayPalPaymentInfo {
  paypalOrderId: string;
  captureId: string;
  captureStatus: string;
  amountCents: number;
  currency: string;
  raw: Prisma.InputJsonValue;
}

/* ------------------------------------------------------------------ */
/* 1. Create PayPal Order                                              */
/* ------------------------------------------------------------------ */
const createPayPalOrder = async (
  payload: ICreateCheckoutSessionPayload,
  userId?: string
): Promise<ICreatePayPalOrderResponse> => {
  const { customerEmail, items } = payload;

  const clientId = process.env.PAYPAL_CLIENT_ID || config.paypal.client_id;
  const clientSecret =
    process.env.PAYPAL_CLIENT_SECRET || config.paypal.client_secret;
  if (!clientId || !clientSecret) {
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "PayPal credentials are not configured"
    );
  }

  // Names, numbers and prices come from the database, never from the browser
  // (same function as the Stripe checkout).
  const { lines, totalCents, orderItemsData } = await priceCart(items);

  const paypalItems: IPayPalLineItem[] = lines.map(
    ({ catalogItem, quantity, unitCents }) => ({
      name: displayNameWithNumber(catalogItem).substring(0, 127),
      description: catalogItem.subtitle?.substring(0, 127) || undefined,
      sku: (catalogItem.itemNumber || catalogItem.slug).substring(0, 127),
      unitAmount: {
        currencyCode: "USD",
        value: (unitCents / 100).toFixed(2),
      },
      quantity: quantity.toString(),
    })
  );

  const totalAmount = fromCents(totalCents);
  const totalValue = totalAmount.toFixed(2);

  // PENDING order
  const order = await prisma.order.create({
    data: {
      userId: userId || null,
      ...buyerOrderFields(payload),
      status: OrderStatus.PENDING,
      totalAmount,
      currency: CURRENCY,
      provider: PaymentProvider.PAYPAL,
      items: { create: orderItemsData },
    },
  });

  await recordBuyerExtras(payload, userId);

  // PayPal order
  try {
    const response = await paypalOrdersController.ordersCreate({
      paypalRequestId: `paypal_create_${order.id}`,
      body: {
        intent: CheckoutPaymentIntent.Capture,
        purchaseUnits: [
          {
            referenceId: order.id,
            customId: order.id,
            description: `${process.env.APP_NAME || "Order"} #${order.id
              .slice(-8)
              .toUpperCase()}`,
            amount: {
              currencyCode: "USD",
              value: totalValue,
              breakdown: {
                itemTotal: { currencyCode: "USD", value: totalValue },
              },
            },
            items: paypalItems,
          },
        ],
      },
    });

    const paypalOrderId = response.result.id;
    if (!paypalOrderId) {
      throw new Error("Missing order ID from PayPal create response");
    }

    await prisma.order.update({
      where: { id: order.id },
      data: { providerSessionId: paypalOrderId },
    });

    logger.info(`PayPal order ${paypalOrderId} created for order ${order.id}`);

    return { orderId: order.id, paypalOrderId };
  } catch (error: unknown) {
    await prisma.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.FAILED },
    });
    logger.error(`PayPal order creation failed for ${order.id}:`, error);
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Failed to initiate PayPal payment"
    );
  }
};

/* ------------------------------------------------------------------ */
/* 2. Finalize (capture endpoint ar cron, dutoi eta use kore)          */
/* ------------------------------------------------------------------ */
const finalizePayPalPayment = async (
  orderId: string,
  info: IPayPalPaymentInfo
): Promise<boolean> => {
  const becamePaid = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) {
      throw new ApiError(
        httpStatus.INTERNAL_SERVER_ERROR,
        `Order ${orderId} not found`
      );
    }

    // PayPal order ar amader order milte hobe
    if (
      order.provider !== PaymentProvider.PAYPAL ||
      order.providerSessionId !== info.paypalOrderId
    ) {
      logger.error(
        `PayPal order mismatch: order=${orderId} paypal=${info.paypalOrderId}`
      );
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        "PayPal order does not belong to this order"
      );
    }

    // Ek capture onno order e use hote dibo na
    const existingPayment = await tx.payment.findUnique({
      where: { providerPaymentId: info.captureId },
    });
    if (existingPayment && existingPayment.orderId !== orderId) {
      logger.error(
        `Capture ${info.captureId} belongs to order ${existingPayment.orderId}, attempted for ${orderId}`
      );
      throw new ApiError(
        httpStatus.CONFLICT,
        "Payment already used for another order"
      );
    }

    // Capture COMPLETED na hole PAID kora jabe na (cron pore abar check korbe)
    if (info.captureStatus !== "COMPLETED") {
      logger.warn(
        `PayPal capture ${info.captureId} status=${info.captureStatus}, order ${orderId} not marked PAID`
      );
      return false;
    }

    const expectedCents = toCents(order.totalAmount);
    const mismatch =
      info.amountCents !== expectedCents || info.currency !== order.currency;

    await tx.payment.upsert({
      where: { providerPaymentId: info.captureId },
      update: { status: PaymentStatus.COMPLETED },
      create: {
        orderId,
        provider: PaymentProvider.PAYPAL,
        providerPaymentId: info.captureId,
        amount: fromCents(info.amountCents),
        currency: info.currency,
        status: PaymentStatus.COMPLETED,
        rawPayload: info.raw,
      },
    });

    if (mismatch) {
      await tx.order.updateMany({
        where: { id: orderId, status: { in: PAYABLE_STATES } },
        data: { status: OrderStatus.REVIEW },
      });
      logger.error(
        `PAYMENT MISMATCH PayPal order=${orderId} expected=${expectedCents} ${order.currency} got=${info.amountCents} ${info.currency}`
      );
      return false;
    }

    const updated = await tx.order.updateMany({
      where: { id: orderId, status: { in: PAYABLE_STATES } },
      data: { status: OrderStatus.PAID, paidAt: new Date() },
    });

    if (updated.count === 1) {
      logger.info(`PayPal order ${orderId} transitioned to PAID`);
      await recordOrderEvent(tx, orderId, OrderEventType.PAID);
      await OutboxService.enqueueOrderConfirmation(tx, orderId);
      return true;
    }

    if (order.status !== OrderStatus.PAID) {
      logger.error(
        `PayPal payment received but order ${orderId} is in state ${order.status}. Manual check needed.`
      );
    }
    return false;
  });

  if (becamePaid) OutboxService.triggerOutboxSoon();
  return becamePaid;
};

/** PayPal order response theke capture info ber kore */
const settleFromPayPalOrder = async (
  orderId: string,
  paypalOrderId: string,
  ppOrder: PayPalOrder
) => {
  const unit = ppOrder.purchaseUnits?.[0];

  if (!unit || unit.customId !== orderId) {
    logger.error(
      `PayPal custom_id mismatch: expected=${orderId} got=${unit?.customId}`
    );
    throw new ApiError(httpStatus.BAD_REQUEST, "PayPal order does not match");
  }

  const capture = unit.payments?.captures?.[0];
  if (!capture?.id || !capture.amount?.value) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      "PayPal capture details missing"
    );
  }

  await finalizePayPalPayment(orderId, {
    paypalOrderId,
    captureId: capture.id,
    captureStatus: String(capture.status),
    amountCents: toCents(parseFloat(capture.amount.value)),
    currency: String(capture.amount.currencyCode).toUpperCase(),
    raw: ppOrder as unknown as Prisma.InputJsonValue,
  });
};

/* ------------------------------------------------------------------ */
/* 3. Capture Order (frontend onApprove theke)                         */
/* ------------------------------------------------------------------ */
const capturePayPalOrder = async (payload: ICapturePayPalOrderPayload) => {
  const { orderId, paypalOrderId } = payload;

  const order = await prisma.order.findUnique({ where: { id: orderId } });

  // Client er pathano paypalOrderId amader order er shathe mile kina
  if (
    !order ||
    order.provider !== PaymentProvider.PAYPAL ||
    order.providerSessionId !== paypalOrderId
  ) {
    throw new ApiError(httpStatus.NOT_FOUND, "Order not found");
  }

  if (
    order.status === OrderStatus.PAID ||
    order.status === OrderStatus.FULFILLED
  ) {
    return { orderId: order.id, status: order.status };
  }

  if (!PAYABLE_STATES.includes(order.status)) {
    throw new ApiError(
      httpStatus.CONFLICT,
      `Order cannot be captured in state ${order.status}`
    );
  }

  let ppOrder: PayPalOrder;
  try {
    const res = await paypalOrdersController.ordersCapture({
      id: paypalOrderId,
      paypalRequestId: `paypal_capture_${orderId}`,
      prefer: "return=representation",
    });
    ppOrder = res.result;
  } catch (captureErr: unknown) {
    // Capture fail holeo payment hoye thakte pare (retry, timeout, already captured).
    logger.warn(
      `PayPal capture call failed for ${orderId}, checking order status`,
      captureErr
    );
    try {
      const res = await paypalOrdersController.ordersGet({ id: paypalOrderId });
      ppOrder = res.result;
    } catch (getErr: unknown) {
      logger.error(`PayPal ordersGet failed for ${orderId}:`, getErr);
      throw new ApiError(
        httpStatus.BAD_GATEWAY,
        "Could not confirm PayPal payment"
      );
    }
    if (String(ppOrder.status) !== "COMPLETED") {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        "PayPal payment was not completed"
      );
    }
  }

  await settleFromPayPalOrder(orderId, paypalOrderId, ppOrder);

  // Asol status DB theke
  const fresh = await prisma.order.findUnique({
    where: { id: orderId },
    select: { status: true },
  });
  return { orderId, status: fresh?.status ?? order.status };
};

/* ------------------------------------------------------------------ */
/* 4. Sync (reconciliation cron er jonno)                              */
/* ------------------------------------------------------------------ */
const syncPayPalOrder = async (
  orderId: string,
  paypalOrderId: string
): Promise<string> => {
  const res = await paypalOrdersController.ordersGet({ id: paypalOrderId });
  const ppOrder = res.result;
  const status = String(ppOrder.status);

  if (status === "COMPLETED") {
    await settleFromPayPalOrder(orderId, paypalOrderId, ppOrder);
  } else if (status === "APPROVED") {
    // Customer approve korechilo kintu capture hoyni (frontend crash etc.)
    await capturePayPalOrder({ orderId, paypalOrderId });
  }

  return status;
};

export const PayPalService = {
  createPayPalOrder,
  capturePayPalOrder,
  syncPayPalOrder,
};