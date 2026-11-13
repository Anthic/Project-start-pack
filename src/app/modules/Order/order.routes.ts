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
import { OrderAdminController } from "./order.admin.controller";
import auth from "../../middlewares/auth";
import { UserRole } from "@prisma/client";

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

// Admin: who bought what, and whether the client has emailed the links yet.
// Declared before "/:id/status" so "admin" is never read as an order id.
router.get("/admin/customers", auth(UserRole.ADMIN), OrderAdminController.getCustomers);
router.get("/admin/customers/export", auth(UserRole.ADMIN), OrderAdminController.exportCustomers);
router.get("/admin/emails", auth(UserRole.ADMIN), OrderAdminController.getEmails);
router.post("/admin/emails/:id/retry", auth(UserRole.ADMIN), OrderAdminController.retryEmail);
router.get("/admin/overview", auth(UserRole.ADMIN), OrderAdminController.getOverview);
router.get("/admin", auth(UserRole.ADMIN), OrderAdminController.getOrders);
router.get("/admin/:id", auth(UserRole.ADMIN), OrderAdminController.getOrderById);
router.patch(
  "/admin/:id/links-sent",
  auth(UserRole.ADMIN),
  OrderAdminController.markLinksSent
);
router.patch(
  "/admin/:id/links-not-sent",
  auth(UserRole.ADMIN),
  OrderAdminController.markLinksNotSent
);

// Success page polling
router.get("/:id/status", orderStatusRateLimiter, OrderController.getStatus);

export const OrderRoutes = router;