import "dotenv/config"
import { z } from "zod";

const EnvSchema = z.object({
  // App
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.string().default("8000"),

  // Database
  DATABASE_URL: z
    .string()
    .url()
    .refine((val) => val.startsWith("postgresql://") || val.startsWith("postgres://"), {
      message: "DATABASE_URL must start with postgresql:// or postgres://",
    }),

  // JWT
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  EXPIRES_IN: z.string().default("15m"),
  REFRESH_TOKEN_SECRET: z.string().min(32, "REFRESH_TOKEN_SECRET must be at least 32 characters"),
  REFRESH_TOKEN_EXPIRES_IN: z.string().default("7d"),

  // Redis
  REDIS_HOST: z.string().default("127.0.0.1"),
  REDIS_PORT: z.string().default("6379"),
  REDIS_PASSWORD: z.string().optional(),

  // Email (optional for startup)
  EMAIL: z.string().email().optional().or(z.literal("")),
  APP_PASS: z.string().optional().or(z.literal("")),
  // SMTP server (e.g. cPanel mail). When SMTP_HOST is empty, Gmail is used with EMAIL / APP_PASS.
  SMTP_HOST: z.string().optional().or(z.literal("")),
  SMTP_PORT: z.string().default("465"),
  // "true" = implicit TLS (port 465). Default: true only for port 465.
  SMTP_SECURE: z.enum(["true", "false"]).optional().or(z.literal("")),
  // Sender display name used in emails (shown to buyers)
  APP_NAME: z.string().default("Galexis"),
  // Every order receipt is also sent (BCC) to this address
  ORDER_COPY_EMAIL: z.string().email().default("daniel@danielthehealer.com"),
  // Optional. When set, replies to any email we send go to this address instead of the sender mailbox.
  MAIL_REPLY_TO: z.string().email().optional().or(z.literal("")),

  // Frontend
  FRONTEND_URL: z.string().url().default("http://localhost:3000"),
  BACKEND_IMAGE_URL: z.string().optional(),
  RESET_PASS_LINK: z.string().optional(),

  // Super Admin Credentials
  // No built-in defaults: a default admin password is a known password. Required in production.
  SUPER_ADMIN_EMAIL: z.string().email().optional().or(z.literal("")),
  SUPER_ADMIN_PASSWORD: z
    .string()
    .min(12, "SUPER_ADMIN_PASSWORD must be at least 12 characters")
    .optional()
    .or(z.literal("")),

   // Sentry (Production Error Tracking)
  SENTRY_DSN: z.string().url().optional().or(z.literal(""))
}).superRefine((value, ctx) => {
  if (value.NODE_ENV === "production") {
    if (!value.SUPER_ADMIN_EMAIL) {
      ctx.addIssue({ code: "custom", path: ["SUPER_ADMIN_EMAIL"], message: "Required in production" });
    }
    if (!value.SUPER_ADMIN_PASSWORD) {
      ctx.addIssue({ code: "custom", path: ["SUPER_ADMIN_PASSWORD"], message: "Required in production" });
    }
  }
});


const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables detected. Server cannot start:\n");
  const errors = parsed.error.format();
  Object.entries(errors).forEach(([key, val]) => {
    if (key === "_errors") return;
    const messages = (val as any)?._errors?.join(", ");
    if (messages) console.error(`  ● ${key}: ${messages}`);
  });
  process.exit(1);
}

export const env = parsed.data;
