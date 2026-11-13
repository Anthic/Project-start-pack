import { z } from "zod";

const emptyToNull = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? null : value;

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must look like 2026-12-05")
  .refine((value) => {
    const [y, m, d] = value.split("-").map(Number);
    const check = new Date(Date.UTC(y, m - 1, d));
    return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
  }, "That date does not exist");

const timeString = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must look like 15:30");

// Rendered as a link on the public page, so only web addresses are allowed
// (a "javascript:" address would run code when clicked).
const zoomLink = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .max(500, "The link is too long")
    .url("Enter a full web address, for example https://zoom.us/j/123")
    .refine((value) => /^https?:\/\//i.test(value), "The link must start with http:// or https://")
    .nullable()
    .optional()
);

const longText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());

const published = z.preprocess((value) => {
  if (value === "true") return true;
  if (value === "false") return false;
  return value;
}, z.boolean());

const createEventValidationSchema = z.object({
  body: z.object({
    title: z
      .string({ required_error: "Event title is required" })
      .trim()
      .min(2, "Title must be at least 2 characters")
      .max(200, "Title is too long"),
    date: dateString,
    startTime: timeString,
    endTime: timeString,
    excerpt: longText(600),
    description: longText(20000),
    zoomLink,
    isPublished: published.optional(),
  }),
});

const updateEventValidationSchema = z.object({
  body: z.object({
    title: z.string().trim().min(2).max(200).optional(),
    date: dateString.optional(),
    startTime: timeString.optional(),
    endTime: timeString.optional(),
    excerpt: longText(600),
    description: longText(20000),
    zoomLink,
    isPublished: published.optional(),
  }),
});

const publicListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
  range: z.enum(["upcoming", "past"]).optional(),
  searchTerm: z.string().trim().max(100).optional(),
  // Calendar views ask for a stretch of days (Pacific dates, both ends included).
  fromDate: dateString.optional(),
  toDate: dateString.optional(),
});

const adminListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
  range: z.enum(["upcoming", "past", "all"]).optional().default("all"),
  searchTerm: z.string().trim().max(100).optional(),
});

export const EventValidation = {
  createEventValidationSchema,
  updateEventValidationSchema,
  publicListQuerySchema,
  adminListQuerySchema,
};
