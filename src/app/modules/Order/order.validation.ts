import { OrderStatus } from "@prisma/client";
import { z } from "zod";

const createCheckoutSessionZodSchema = z.object({
  body: z.object({
    customerEmail: z
      .string({ required_error: "Customer email is required" })
      .trim()
      .toLowerCase()
      .email({ message: "Invalid email address" }),
    customerName: z.string().trim().max(100).optional(),
    items: z
      .array(
        z.object({
          catalogItemId: z.string({
            required_error: "catalogItemId is required",
          }),
          quantity: z
            .number({ required_error: "quantity is required" })
            .int()
            .min(1, { message: "Quantity must be at least 1" })
            .max(10, { message: "Quantity cannot exceed 10 per item" }),
        })
      )
      .min(1, { message: "Cart cannot be empty" })
      .max(20, { message: "Cart cannot have more than 20 items" }),
  }),
});

const capturePayPalOrderZodSchema = z.object({
  body: z.object({
    orderId: z
      .string({ required_error: "orderId is required" })
      .min(1)
      .max(64),
    paypalOrderId: z
      .string({ required_error: "paypalOrderId is required" })
      .min(5)
      .max(64),
  }),
});

const adminOrderListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  status: z.nativeEnum(OrderStatus).optional(),
  searchTerm: z.string().trim().max(100).optional(),
});

const adminOverviewQuerySchema = z.object({
  // Only the ranges the dashboard offers.
  days: z.coerce.number().int().refine((n) => [7, 30, 90].includes(n), "days must be 7, 30 or 90").optional().default(30),
});

const adminCustomerListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  searchTerm: z.string().trim().max(100).optional(),
});

const adminEmailListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  status: z.enum(["PENDING", "PROCESSING", "SENT", "FAILED"]).optional(),
});

export const OrderValidation = {
  adminEmailListQuerySchema,
  adminCustomerListQuerySchema,
  adminOverviewQuerySchema,
  createCheckoutSessionZodSchema,
  capturePayPalOrderZodSchema,
  adminOrderListQuerySchema,
};