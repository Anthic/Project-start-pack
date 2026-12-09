import { OrderStatus } from "@prisma/client";
import { z } from "zod";

// Optional text from the form: an empty box means "not given".
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

const createCheckoutSessionZodSchema = z.object({
  body: z.object({
    customerEmail: z
      .string({ required_error: "Customer email is required" })
      .trim()
      .toLowerCase()
      .email({ message: "Invalid email address" }),
    customerName: z.string().trim().max(100).optional(),
    firstName: z
      .string({ required_error: "First name is required" })
      .trim()
      .min(1, { message: "First name is required" })
      .max(60),
    lastName: z
      .string({ required_error: "Last name is required" })
      .trim()
      .min(1, { message: "Last name is required" })
      .max(60),
    phone: optionalText(40),
    country: optionalText(80),
    city: optionalText(80),
    state: optionalText(80),
    postalCode: optionalText(20),
    comment: optionalText(1000),
    mailingListOptIn: z.boolean().optional().default(false),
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
  fulfillment: z.enum(["pending"]).optional(),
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
  status: z.enum(["PENDING", "PROCESSING", "SENT", "FAILED", "ABANDONED"]).optional(),
});

const adminNoteBodySchema = z.object({
  note: z.string().trim().min(1, "Note cannot be empty").max(2000),
});

const adminOptionalNoteBodySchema = z.object({
  note: z.string().trim().max(500).optional(),
});

const adminBulkFulfillBodySchema = z.object({
  orderIds: z.array(z.string().min(1).max(64)).min(1).max(50),
});

const isRealDay = (v: string) => {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDay, "Not a real date");

const adminSalesReportQuerySchema = z
  .object({
    from: dayString,
    to: dayString,
    bucket: z.enum(["day", "week", "month"]).default("day"),
    block: z.enum(["series", "categories", "items", "providers"]).default("series"),
  })
  .refine((v) => v.from <= v.to, { message: "'from' must not be after 'to'" })
  .refine((v) => new Date(v.to).getTime() - new Date(v.from).getTime() <= 731 * 86400_000, {
    message: "The range can be at most 2 years",
  });

const adminCustomerOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const adminCustomerNoteBodySchema = z.object({ note: z.string().max(2000) });

export const OrderValidation = {
  adminSalesReportQuerySchema,
  adminCustomerOrdersQuerySchema,
  adminCustomerNoteBodySchema,
  adminNoteBodySchema,
  adminOptionalNoteBodySchema,
  adminBulkFulfillBodySchema,
  adminEmailListQuerySchema,
  adminCustomerListQuerySchema,
  adminOverviewQuerySchema,
  createCheckoutSessionZodSchema,
  capturePayPalOrderZodSchema,
  adminOrderListQuerySchema,
};