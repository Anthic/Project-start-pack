import { Request, Response } from "express";
import httpStatus from "http-status";
import Stripe from "stripe";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import config from "../../../config";
import stripe from "../../../helpers/stripe/stripe";
import logger from "../../../utils/logger";
import { OrderService } from "./order.service";

const createStripeCheckout = catchAsync(async (req: Request, res: Response) => {
  const userId = (req as Request & { user?: { id?: string } }).user?.id;
  const result = await OrderService.createStripeCheckoutSession(
    req.body,
    userId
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
    // 500 dile Stripe retry korbe
    logger.error(`Error processing Stripe webhook ${event.id}:`, error);
    return res
      .status(httpStatus.INTERNAL_SERVER_ERROR)
      .send("Error processing webhook");
  }
};

const getStatus = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const result = await OrderService.getOrderStatus(id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Order status fetched successfully",
    data: result,
  });
});

export const OrderController = {
  createStripeCheckout,
  stripeWebhook,
  getStatus,
};