import { z } from "zod";

const listQuerySchema = z.object({
  status: z.enum(["open", "resolved", "all"]).default("open"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const settingsBodySchema = z
  .object({
    linkOverdueHours: z.number().int().min(1).max(720),
    pendingStuckMinutes: z.number().int().min(5).max(10080),
    noSalesDays: z.number().int().min(0).max(90),
    notifyEmail: z.union([z.string().trim().email().max(254), z.literal(""), z.null()]),
  })
  .partial()
  .strict();

export const AlertValidation = { listQuerySchema, settingsBodySchema };
