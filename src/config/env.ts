import { z } from "zod";

export const EnvSchema = z
  .object({
    // App
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.string().default("8000"),
    // Reverse proxies in front of the app: Caddy/nginx = 1, Cloudflare + nginx = 2, none = 0.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),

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

    // Frontend
    FRONTEND_URL: z.string().url().default("http://localhost:3000"),
    BACKEND_IMAGE_URL: z.string().optional(),
    RESET_PASS_LINK: z.string().optional(),

    // Super admin: NO defaults. Required in production (see superRefine below).
    SUPER_ADMIN_EMAIL: z.string().trim().toLowerCase().email().optional(),
    SUPER_ADMIN_PASSWORD: z.string().min(12, "SUPER_ADMIN_PASSWORD must be at least 12 characters").optional(),

    // Google sign-in (server-side ID token verification)
    GOOGLE_CLIENT_ID: z.string().optional(),

    // Bull Board (queue dashboard). Off unless explicitly enabled.
    ENABLE_BULL_BOARD: z.enum(["true", "false"]).default("false"),
    BULL_BOARD_USER: z.string().min(1).optional(),
    BULL_BOARD_PASSWORD: z.string().min(16, "BULL_BOARD_PASSWORD must be at least 16 characters").optional(),

    // Sentry (Production Error Tracking)
    SENTRY_DSN: z.string().url().optional().or(z.literal("")),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production") {
      if (!env.SUPER_ADMIN_EMAIL) {
        ctx.addIssue({ code: "custom", path: ["SUPER_ADMIN_EMAIL"], message: "Required in production" });
      } else if (/@(yopmail|mailinator|example)\./i.test(env.SUPER_ADMIN_EMAIL)) {
        ctx.addIssue({
          code: "custom",
          path: ["SUPER_ADMIN_EMAIL"],
          message: "Use a real mailbox you control, not a public disposable inbox",
        });
      }
      if (!env.SUPER_ADMIN_PASSWORD || env.SUPER_ADMIN_PASSWORD.length < 16) {
        ctx.addIssue({
          code: "custom",
          path: ["SUPER_ADMIN_PASSWORD"],
          message: "Required in production, at least 16 characters",
        });
      }
    }

    if (env.NODE_ENV === "production" && !env.BACKEND_IMAGE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["BACKEND_IMAGE_URL"],
        message: "Required in production (public base URL of /uploads), otherwise image links become 'undefined/...'",
      });
    }

    if (env.ENABLE_BULL_BOARD === "true") {
      if (!env.BULL_BOARD_USER) {
        ctx.addIssue({ code: "custom", path: ["BULL_BOARD_USER"], message: "Required when ENABLE_BULL_BOARD=true" });
      }
      if (!env.BULL_BOARD_PASSWORD) {
        ctx.addIssue({ code: "custom", path: ["BULL_BOARD_PASSWORD"], message: "Required when ENABLE_BULL_BOARD=true" });
      }
    }
  });

// `KEY=` in a .env file (copied from .env.example) is an empty string, not "unset". Treat it as unset,
// otherwise defaults and optional checks do not apply and e.g. ENABLE_BULL_BOARD="" fails validation.
const rawEnv = Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== ""));

const parsed = EnvSchema.safeParse(rawEnv);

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
