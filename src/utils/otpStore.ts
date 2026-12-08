import * as crypto from "crypto";
import httpStatus from "http-status";
import config from "../config";
import redisClient from "../config/redis";
import ApiError from "../errors/ApiErrors";
import { normalizeEmail } from "./normalizeEmail";

/**
 * One-time passcodes.
 *
 *  otp:hash:<email>   HMAC-SHA256(secret, email + otp). This is the ONLY thing used to verify, so
 *                     reading Redis does not reveal a usable code.
 *  otp:send:<email>   the plaintext code, only so the email worker can put it in the email.
 *                     The worker deletes it right after the mail is sent (and it expires with the OTP).
 *  otp:tries:<email>  wrong-guess counter. After MAX_ATTEMPTS the code is destroyed.
 *
 * Every key also carries the PURPOSE ("verify" = confirm the mailbox, "reset" = password reset), so a
 * code mailed for one purpose can never be used for the other.
 *
 * Issuing is throttled per email (cooldown + hourly cap), so nobody can keep replacing a victim's code,
 * mail-bomb them, or farm fresh guess budgets.
 */
export const OTP_TTL_SECONDS = 300;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_PER_HOUR = 5;

export type OtpPurpose = "verify" | "reset";
const PURPOSES: OtpPurpose[] = ["verify", "reset"];

// Keys always use the canonical email, so "A@x.com" and "a@x.com" can never hold two different codes.
const hashKey = (email: string, p: OtpPurpose) => `otp:hash:${p}:${normalizeEmail(email)}`;
const sendKey = (email: string, p: OtpPurpose) => `otp:send:${p}:${normalizeEmail(email)}`;
const triesKey = (email: string, p: OtpPurpose) => `otp:tries:${p}:${normalizeEmail(email)}`;
const coolKey = (email: string, p: OtpPurpose) => `otp:cool:${p}:${normalizeEmail(email)}`;
const hourKey = (email: string, p: OtpPurpose) => `otp:hour:${p}:${normalizeEmail(email)}`;

const mac = (email: string, otp: string, p: OtpPurpose): string =>
  crypto
    .createHmac("sha256", config.jwt.jwt_secret as string)
    .update(`otp-v2:${p}:${normalizeEmail(email)}:${otp}`)
    .digest("hex");

const generateOtp = (): string =>
  crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");

/**
 * Create a new code for this email and purpose, replacing any older one.
 * Returns false (and changes nothing) when the email asked too recently / too often:
 * callers must then NOT send another email, and must answer exactly as if they had.
 */
export const issueOtp = async (email: string, purpose: OtpPurpose = "verify"): Promise<boolean> => {
  const cooled = await redisClient.set(coolKey(email, purpose), "1", "EX", OTP_RESEND_COOLDOWN_SECONDS, "NX");
  if (cooled !== "OK") return false;

  await redisClient.set(hourKey(email, purpose), "0", "EX", 3600, "NX");
  const sentThisHour = await redisClient.incr(hourKey(email, purpose));
  if (sentThisHour > OTP_MAX_PER_HOUR) return false;

  const otp = generateOtp();
  await redisClient
    .multi()
    .set(hashKey(email, purpose), mac(email, otp, purpose), "EX", OTP_TTL_SECONDS)
    .set(sendKey(email, purpose), otp, "EX", OTP_TTL_SECONDS)
    .del(triesKey(email, purpose))
    .exec();
  return true;
};

/** Worker side: read the plaintext to email it. Returns null if the OTP is gone. */
export const peekOtpForSending = (email: string, purpose: OtpPurpose = "verify"): Promise<string | null> =>
  redisClient.get(sendKey(email, purpose));

/** Worker side: call after the email was sent so the plaintext no longer exists anywhere. */
export const discardOtpSendCopy = async (email: string, purpose: OtpPurpose = "verify"): Promise<void> => {
  await redisClient.del(sendKey(email, purpose));
};

/** Remove every trace of every OTP for this email (account changes, takeover cleanup). */
export const clearOtp = async (email: string): Promise<void> => {
  await redisClient.del(
    ...PURPOSES.flatMap((p) => [hashKey(email, p), sendKey(email, p), triesKey(email, p)])
  );
};

/**
 * Check the code and use it up. Throws ApiError on any failure; returns normally only once,
 * for exactly one caller, even if many requests with the right code arrive at the same time.
 */
export const consumeOtp = async (email: string, input: string, purpose: OtpPurpose = "verify"): Promise<void> => {
  const tries = await redisClient.incr(triesKey(email, purpose));
  if (tries === 1) await redisClient.expire(triesKey(email, purpose), OTP_TTL_SECONDS);

  if (tries > OTP_MAX_ATTEMPTS) {
    await redisClient.del(hashKey(email, purpose), sendKey(email, purpose));
    throw new ApiError(
      httpStatus.TOO_MANY_REQUESTS,
      "Too many incorrect attempts. Please request a new OTP."
    );
  }

  const stored = await redisClient.get(hashKey(email, purpose));
  if (!stored) {
    throw new ApiError(httpStatus.BAD_REQUEST, "OTP has expired.");
  }

  const given = Buffer.from(mac(email, input, purpose));
  const expected = Buffer.from(stored);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid OTP or email.");
  }

  // One-time use: DEL returns 1 only for the single caller that actually removed the key.
  const removed = await redisClient.del(hashKey(email, purpose));
  if (removed !== 1) {
    throw new ApiError(httpStatus.BAD_REQUEST, "OTP has expired.");
  }
  await redisClient.del(triesKey(email, purpose), sendKey(email, purpose));
};
