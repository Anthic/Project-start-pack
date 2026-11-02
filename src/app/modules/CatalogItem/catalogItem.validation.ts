import { MediaType } from "@prisma/client";
import { z } from "zod";

const createCatalogItemValidationSchema = z.object({
  body: z.object({
    categoryId: z.string({
      required_error: "Category ID is required",
    }),
    title: z.string({
      required_error: "Item title is required",
    }).min(2, "Title must be at least 2 characters"),
    slug: z.string().optional(),
    mediaType: z.nativeEnum(MediaType).optional().default(MediaType.VIDEO),
    subtitle: z.string().optional(),
    description: z.string().optional(),
    price: z.coerce.number().nonnegative().optional(),
    buyUrl: z.string().url("Buy URL must be a valid URL").optional().or(z.literal("")),
    displayOrder: z.coerce.number().int().nonnegative().optional(),
    isPublished: z.preprocess((val) => val === "true" || val === true, z.boolean().optional()),
  }),
});

const updateCatalogItemValidationSchema = z.object({
  body: z.object({
    categoryId: z.string().optional(),
    title: z.string().min(2).optional(),
    slug: z.string().optional(),
    mediaType: z.nativeEnum(MediaType).optional(),
    subtitle: z.string().optional(),
    description: z.string().optional(),
    price: z.coerce.number().nonnegative().optional(),
    buyUrl: z.string().url("Buy URL must be a valid URL").optional().or(z.literal("")),
    displayOrder: z.coerce.number().int().nonnegative().optional(),
    isPublished: z.preprocess((val) => val === "true" || val === true, z.boolean().optional()),
  }),
});

export const CatalogItemValidation = {
  createCatalogItemValidationSchema,
  updateCatalogItemValidationSchema,
};
