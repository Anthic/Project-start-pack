import { MediaType } from "@prisma/client";
import { z } from "zod";
import { MAX_PRICE, hasValidCents } from "../../../utils/money";
import {
  CATALOG_DEFAULT_PAGE_SIZE,
  CATALOG_MAX_PAGE_SIZE,
} from "./catalogItem.constants";

// Multipart forms send every value as a string and send "" for an empty input.
const emptyToNull = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? null : value;

const booleanFromForm = z.preprocess((value) => {
  if (value === "true" || value === true) return true;
  if (value === "false" || value === false) return false;
  return value;
}, z.boolean());

const itemNumberSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .max(20, "Item number cannot be longer than 20 characters")
    .nullable()
    .optional()
);

const lengthSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .max(100, "Length cannot be longer than 100 characters")
    .nullable()
    .optional()
);

// US dollars with at most two decimals, so no cent is lost when the amount is charged.
const moneySchema = z.coerce
  .number()
  .nonnegative()
  .max(MAX_PRICE, "Price is too large")
  .refine(hasValidCents, "Price can have at most 2 decimals (for example 19.99)");

const salePriceSchema = z.preprocess(
  emptyToNull,
  moneySchema.nullable().optional()
);

const createCatalogItemValidationSchema = z.object({
  body: z.object({
    categoryId: z.string({
      required_error: "Category ID is required",
    }),
    title: z.string({
      required_error: "Item title is required",
    }).min(2, "Title must be at least 2 characters"),
    slug: z.string().optional(),
    itemNumber: itemNumberSchema,
    mediaType: z.nativeEnum(MediaType).optional().default(MediaType.VIDEO),
    subtitle: z.string().optional(),
    description: z.string().optional(),
    price: moneySchema.optional(),
    isOnSale: booleanFromForm.optional(),
    salePrice: salePriceSchema,
    length: lengthSchema,
    buyUrl: z.string().url("Buy URL must be a valid URL").optional().or(z.literal("")),
    displayOrder: z.coerce.number().int().nonnegative().optional(),
    isPublished: booleanFromForm.optional(),
  }),
});

const updateCatalogItemValidationSchema = z.object({
  body: z.object({
    categoryId: z.string().optional(),
    title: z.string().min(2).optional(),
    slug: z.string().optional(),
    itemNumber: itemNumberSchema,
    mediaType: z.nativeEnum(MediaType).optional(),
    subtitle: z.string().optional(),
    description: z.string().optional(),
    price: moneySchema.optional(),
    isOnSale: booleanFromForm.optional(),
    salePrice: salePriceSchema,
    length: lengthSchema,
    buyUrl: z.string().url("Buy URL must be a valid URL").optional().or(z.literal("")),
    displayOrder: z.coerce.number().int().nonnegative().optional(),
    isPublished: booleanFromForm.optional(),
  }),
});

const paginationShape = {
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(CATALOG_MAX_PAGE_SIZE)
    .optional()
    .default(CATALOG_DEFAULT_PAGE_SIZE),
};

const filterShape = {
  searchTerm: z.string().trim().max(100).optional(),
  categoryId: z.string().max(64).optional(),
  categorySlug: z.string().max(120).optional(),
  mediaType: z.nativeEnum(MediaType).optional(),
};

// Unknown query params (including `isPublished`) are dropped for the public list.
const publicListQuerySchema = z.object({ ...paginationShape, ...filterShape });

const adminListQuerySchema = z.object({
  ...paginationShape,
  ...filterShape,
  isPublished: booleanFromForm.optional(),
});

export const CatalogItemValidation = {
  createCatalogItemValidationSchema,
  updateCatalogItemValidationSchema,
  publicListQuerySchema,
  adminListQuerySchema,
};
