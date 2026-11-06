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

export const OrderValidation = {
  createCheckoutSessionZodSchema,
  capturePayPalOrderZodSchema,
};