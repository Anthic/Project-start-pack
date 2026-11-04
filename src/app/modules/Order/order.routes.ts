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

router.post(
  "/stripe/checkout",
  checkoutRateLimiter,
  requireIdempotencyKey,
  validateRequest(OrderValidation.createCheckoutSessionZodSchema),
  idempotencyMiddleware,
  OrderController.createStripeCheckout
);

router.get("/:id/status", orderStatusRateLimiter, OrderController.getStatus);

export const OrderRoutes = router;