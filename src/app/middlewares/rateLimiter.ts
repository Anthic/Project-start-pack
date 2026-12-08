import { Request } from "express";
import rateLimit, { ipKeyGenerator, Options } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import redisClient from "../../config/redis";

/**
 * Rate limiters.
 *
 * - Counters live in Redis, so they survive restarts and are shared by every instance.
 * - Every limiter has its own Redis prefix, so one route's counter never eats another's budget.
 * - req.ip is only the real client IP when `trust proxy` is set correctly (see app.ts).
 * - Sensitive routes are counted per IP + email, so one attacker cannot lock everybody out.
 */

const store = (prefix: string) =>
  new RedisStore({
    prefix: `rl:${prefix}:`,
    sendCommand: (...args: string[]) =>
      redisClient.call(args[0], ...args.slice(1)) as Promise<any>,
  });

const ipKey = (req: Request) => ipKeyGenerator(req.ip ?? "unknown");

/** IP + the (already trimmed/lower-cased) email from the body. Put this limiter AFTER validateRequest. */
const ipAndEmailKey = (req: Request) =>
  `${ipKey(req)}:${String(req.body?.email ?? "").trim().toLowerCase()}`;

const make = (
  prefix: string,
  windowMs: number,
  limit: number,
  message: string,
  extra: Partial<Options> = {}
) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    store: store(prefix),
    message: { success: false, message },
    ...extra,
  });

const MIN = 60 * 1000;

// ── Login: 5 failed tries per IP+email, plus a wider per-IP net for many-email attacks ──
export const loginLimiter = make(
  "login",
  15 * MIN,
  5,
  "Too many login attempts. Please try again after 15 minutes.",
  { skipSuccessfulRequests: true, keyGenerator: ipAndEmailKey }
);

// ── One loose per-IP limit for all public auth routes (login, register, otp, reset) ──
export const authIpLimiter = make(
  "auth-ip",
  15 * MIN,
  60,
  "Too many requests from this network. Please try again later.",
  { keyGenerator: ipKey }
);

// ── OTP routes: each has its own counter ──
export const otpVerifyLimiter = make(
  "otp-verify",
  15 * MIN,
  10,
  "Too many OTP attempts. Please try again later.",
  { keyGenerator: ipAndEmailKey }
);

export const otpRequestLimiter = make(
  "otp-request",
  5 * MIN,
  3,
  "Too many OTP requests. Please try again after 5 minutes.",
  { keyGenerator: ipAndEmailKey }
);

export const resetPasswordLimiter = make(
  "reset-password",
  15 * MIN,
  10,
  "Too many password reset attempts. Please try again later.",
  { keyGenerator: ipAndEmailKey }
);

// ── Google sign-in: no email in the body (it is inside the token), so per IP ──
export const socialLoginLimiter = make(
  "social-login",
  15 * MIN,
  20,
  "Too many sign-in attempts. Please try again later.",
  { keyGenerator: ipKey }
);

// ── Bull Board: only failed attempts count ──
export const adminPanelLimiter = make(
  "admin-panel",
  15 * MIN,
  5,
  "Too many attempts. Please try again after 15 minutes.",
  { skipSuccessfulRequests: true, keyGenerator: ipKey }
);

// ── Whole API: generous, and fails open if Redis is briefly down so the site stays up ──
export const apiLimiter = make(
  "api",
  MIN,
  300,
  "Too many requests. Please slow down.",
  { keyGenerator: ipKey, passOnStoreError: true }
);
