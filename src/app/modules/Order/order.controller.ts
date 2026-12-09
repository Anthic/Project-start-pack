import { Request, Response } from "express";
import httpStatus from "http-status";
import Stripe from "stripe";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import config from "../../../config";
import stripe from "../../../helpers/stripe/stripe";
import logger from "../../../utils/logger";
import { OrderService } from "./order.service";
import { PayPalService } from "./order.paypal.service";

const getUserId = (req: Request) =>
  (req as Request & { user?: { id?: string } }).user?.id;

/* ---------------------------- Stripe ---------------------------- */
const createStripeCheckout = catchAsync(async (req: Request, res: Response) => {
  const result = await OrderService.createStripeCheckoutSession(
    req.body,
    getUserId(req)
  );

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Stripe Checkout session created successfully",
    data: result,
  });
});

// req.body must be raw Buffer (app.ts e express.raw dewa ache)
const stripeWebhook = async (req: Request, res: Response) => {
  const sig = req.headers["stripe-signature"];
  const webhookSecret = config.stripe.stripe_webhook_secret;

  if (typeof sig !== "string" || !webhookSecret) {
    logger.error("Missing Stripe webhook signature or STRIPE_WEBHOOK_SECRET");
    return res
      .status(httpStatus.BAD_REQUEST)
      .send("Webhook secret or signature missing");
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    logger.error(`Stripe webhook signature verification failed: ${message}`);
    return res.status(httpStatus.BAD_REQUEST).send("Webhook signature invalid");
  }

  try {
    await OrderService.handleStripeWebhook(event);
    return res.status(httpStatus.OK).json({ received: true });
  } catch (error: unknown) {
    logger.error(`Error processing Stripe webhook ${event.id}:`, error);
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .send("Error processing webhook");
  }
};

/* ---------------------------- PayPal ---------------------------- */
const createPayPalOrder = catchAsync(async (req: Request, res: Response) => {
  const result = await PayPalService.createPayPalOrder(req.body, getUserId(req));

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "PayPal order created successfully",
    data: result,
  });
});

const capturePayPalOrder = catchAsync(async (req: Request, res: Response) => {
  const result = await PayPalService.capturePayPalOrder(req.body);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "PayPal payment processed",
    data: result,
  });
});

/* ---------------------------- Status ---------------------------- */
const getStatus = catchAsync(async (req: Request, res: Response) => {
  const sessionId = req.query.session_id as string | undefined;
  const result = await OrderService.getOrderStatus(req.params.id, sessionId);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Order status fetched successfully",
    data: result,
  });
});

// The signed-in customer's own orders. Matched on the account id only, never on the email, so
// someone who registers with another person's address cannot read that person's guest orders.
const getMyOrders = catchAsync(async (req: Request, res: Response) => {
  const data = await OrderService.getMyOrders(getUserId(req) as string);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Orders retrieved successfully",
    data,
  });
});

export const OrderController = {
  getMyOrders,
  createStripeCheckout,
  stripeWebhook,
  createPayPalOrder,
  capturePayPalOrder,
  getStatus,
};