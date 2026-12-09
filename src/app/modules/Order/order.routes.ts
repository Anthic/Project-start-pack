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
import auth, { optionalAuth } from "../../middlewares/auth";
import { UserRole } from "@prisma/client";

const router = express.Router();

// Stripe
router.post(
  "/stripe/checkout",
  checkoutRateLimiter,
  optionalAuth,
  requireIdempotencyKey,
  validateRequest(OrderValidation.createCheckoutSessionZodSchema),
  idempotencyMiddleware,
  OrderController.createStripeCheckout
);

// PayPal: create
router.post(
  "/paypal/create-order",
  checkoutRateLimiter,
  optionalAuth,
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

// A signed-in customer's own order history. Before "/:id/status" and the admin routes.
router.get("/my", auth(UserRole.USER, UserRole.ADMIN), OrderController.getMyOrders);

// Admin: who bought what, and whether the client has emailed the links yet.
// Declared before "/:id/status" so "admin" is never read as an order id.
router.get("/admin/customers", auth(UserRole.ADMIN), OrderAdminController.getCustomers);
router.get("/admin/customers/export", auth(UserRole.ADMIN), OrderAdminController.exportCustomers);
router.get("/admin/customers/:key", auth(UserRole.ADMIN), OrderAdminController.getCustomerDetail);
router.get("/admin/customers/:key/events", auth(UserRole.ADMIN), OrderAdminController.getCustomerEvents);
router.put("/admin/customers/:key/note", auth(UserRole.ADMIN), OrderAdminController.setCustomerNote);
router.get("/admin/reports/sales", auth(UserRole.ADMIN), OrderAdminController.getSalesReport);
router.get("/admin/reports/sales.csv", auth(UserRole.ADMIN), OrderAdminController.exportSalesReport);
router.get("/admin/emails", auth(UserRole.ADMIN), OrderAdminController.getEmails);
router.post("/admin/emails/:id/retry", auth(UserRole.ADMIN), OrderAdminController.retryEmail);
router.post("/admin/emails/:id/dismiss", auth(UserRole.ADMIN), OrderAdminController.abandonEmail);
router.get("/admin/overview", auth(UserRole.ADMIN), OrderAdminController.getOverview);
router.get("/admin", auth(UserRole.ADMIN), OrderAdminController.getOrders);
router.post("/admin/fulfill-bulk", auth(UserRole.ADMIN), OrderAdminController.markLinksSentBulk);
router.get("/admin/:id", auth(UserRole.ADMIN), OrderAdminController.getOrderById);
router.get("/admin/:id/events", auth(UserRole.ADMIN), OrderAdminController.getOrderEvents);
router.post("/admin/:id/notes", auth(UserRole.ADMIN), OrderAdminController.addOrderNote);
router.patch("/admin/:id/refunded", auth(UserRole.ADMIN), OrderAdminController.markRefunded);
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