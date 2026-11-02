import { SubdivisionType } from "@prisma/client";
import { z } from "zod";

const createCategoryValidationSchema = z.object({
  body: z.object({
    name: z.string({
      required_error: "Category name is required",
    }).min(2, "Category name must be at least 2 characters"),
    subdivision: z.nativeEnum(SubdivisionType, {
      required_error: "Subdivision is required (WORKSHOP_AND_SEMINARS or LIVE_EVENTS)",
    }),
    subtitle: z.string().optional(),
    description: z.string({
      required_error: "Category description is required",
    }),
    displayOrder: z.coerce.number().int().nonnegative().optional(),
  }),
});

const updateCategoryValidationSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    subdivision: z.nativeEnum(SubdivisionType).optional(),
    subtitle: z.string().optional(),
    description: z.string().optional(),
    displayOrder: z.coerce.number().int().nonnegative().optional(),
  }),
});

export const CategoryValidation = {
  createCategoryValidationSchema,
  updateCategoryValidationSchema,
};
