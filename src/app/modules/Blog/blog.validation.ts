import { z } from "zod";

// Multipart forms send every value as a string and "" for an empty input.
const emptyToNull = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? null : value;

const booleanFromForm = z.preprocess((value) => {
  if (value === "true" || value === true) return true;
  if (value === "false" || value === false) return false;
  return value;
}, z.boolean());

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
  .refine((value) => {
    const [y, m, d] = value.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }, "That date does not exist");

// Only web links may be stored: "javascript:" and similar would run code on the public page.
const mediaLink = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .max(2000)
    .refine((value) => {
      try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:";
      } catch {
        return false;
      }
    }, "The link must start with https://")
    .nullable()
    .optional()
);

const optionalText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable().optional());

const createBlogPostValidationSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  subtitle: optionalText(200),
  description: z.string().trim().min(1, "Description is required").max(20000),
  mediaType: z.enum(["AUDIO", "VIDEO"]).default("AUDIO"),
  mediaUrl: mediaLink,
  duration: optionalText(20),
  publishedAt: dateString.optional(),
  isPublished: booleanFromForm.optional(),
});

const updateBlogPostValidationSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  subtitle: optionalText(200),
  description: z.string().trim().min(1).max(20000).optional(),
  mediaType: z.enum(["AUDIO", "VIDEO"]).optional(),
  mediaUrl: mediaLink,
  duration: optionalText(20),
  publishedAt: dateString.optional(),
  isPublished: booleanFromForm.optional(),
  removeCover: booleanFromForm.optional(),
  removeMedia: booleanFromForm.optional(),
});

const publicListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  mediaType: z.enum(["AUDIO", "VIDEO"]).optional(),
});

const adminListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
  mediaType: z.enum(["AUDIO", "VIDEO"]).optional(),
  searchTerm: z.string().trim().max(100).optional(),
});

export const BlogValidation = {
  createBlogPostValidationSchema,
  updateBlogPostValidationSchema,
  publicListQuerySchema,
  adminListQuerySchema,
};

export type CreateBlogPostInput = z.infer<typeof createBlogPostValidationSchema>;
export type UpdateBlogPostInput = z.infer<typeof updateBlogPostValidationSchema>;
