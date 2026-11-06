import express from "express";
import validateRequest from "../../middlewares/validateRequest";
import { idempotencyMiddleware } from "../../middlewares/idempotency";
import { requireIdempotencyKey } from "../../middlewares/requireIdempotencyKey";
import {
  checkoutRateLimiter,
  orderStatusRateLimiter,
} from "../../middlewares/rateLimiter";
import { OrderValidation } from "./order.validation";
import { OrderController } from "./order.controller";

const router = express.Router();

// Stripe
router.post(
  "/stripe/checkout",
  checkoutRateLimiter,
  requireIdempotencyKey,
  validateRequest(OrderValidation.createCheckoutSessionZodSchema),
  idempotencyMiddleware,
  OrderController.createStripeCheckout
);

// PayPal: create
router.post(
  "/paypal/create-order",
  checkoutRateLimiter,
  requireIdempotencyKey,
  validateRequest(OrderValidation.createCheckoutSessionZodSchema),
  idempotencyMiddleware,
  OrderController.createPayPalOrder
);

// PayPal: capture
router.post(
  "/paypal/capture-order",
  checkoutRateLimiter,
  requireIdempotencyKey,
  validateRequest(OrderValidation.capturePayPalOrderZodSchema),
  idempotencyMiddleware,
  OrderController.capturePayPalOrder
);

// Success page polling
router.get("/:id/status", orderStatusRateLimiter, OrderController.getStatus);

export const OrderRoutes = router;