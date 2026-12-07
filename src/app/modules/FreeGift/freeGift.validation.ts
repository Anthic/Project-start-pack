import { z } from "zod";

const name = (label: string) =>
  z
    .string({ required_error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(80, `${label} is too long`);

const signup = z
  .object({
    firstName: name("First name"),
    lastName: name("Last name"),
    email: z
      .string({ required_error: "Email is required" })
      .trim()
      .toLowerCase()
      .email("Enter a valid email address")
      .max(254, "Email is too long"),
  })
  .strip();

const signupValidationSchema = z.object({ body: signup });

const adminListQuerySchema = z.object({
  status: z.enum(["all", "pending", "sent"]).default("pending"),
  searchTerm: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
});

const MAX_BULK = 25;

const bulkSendValidationSchema = z.object({
  body: z
    .object({
      ids: z
        .array(z.string().min(1).max(40))
        .min(1, "Pick at least one person")
        .max(MAX_BULK, `Send to at most ${MAX_BULK} people at a time`),
    })
    .strip(),
});

export const FreeGiftValidation = {
  signupValidationSchema,
  adminListQuerySchema,
  bulkSendValidationSchema,
  MAX_BULK,
};
