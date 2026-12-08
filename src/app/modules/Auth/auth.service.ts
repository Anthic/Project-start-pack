import { UserStatus } from "@prisma/client";
import httpStatus from "http-status";
import { Secret } from "jsonwebtoken";
import config from "../../../config";
import { emailQueue } from "../../../config/queue";
import redisClient from "../../../config/redis";
import ApiError from "../../../errors/ApiErrors";
import * as crypto from "crypto";
import { accessTokenTtlSeconds, issueTokenPair, REFRESH_TOKEN_TTL_MS } from "../../../utils/authTokens";
import { jwtHelpers } from "../../../utils/jwtHelpers";
import logger from "../../../utils/logger";
import { consumeOtp, issueOtp } from "../../../utils/otpStore";
import { comparePassword, hashPassword } from "../../../utils/passwordHelpers";
import { hashToken } from "../../../utils/tokenHelpers";
import { AuthRepository } from "./auth.repository";

type Meta = { ip?: string; userAgent?: string };

/** A second request holding the OLD cookie within this window is a retry / second tab, not theft. */
const ROTATION_GRACE_MS = 20_000;

// Compared against when the email is unknown, so "no such user" costs the same time as "wrong password".
let dummyHash: Promise<string> | undefined;
const getDummyHash = () => (dummyHash ??= hashPassword("not-a-real-password"));

/** Create a session for a fresh token pair. Used by every login path. */
const startSession = async (
  user: { id: string; email: string; role: string; tokenVersion?: number },
  meta?: Meta
) => {
  // The id is chosen up front so the access token can name its session (`sid`).
  const sessionId = crypto.randomUUID();
  const { accessToken, refreshToken } = issueTokenPair(user, sessionId);
  await AuthRepository.createSession({
    id: sessionId,
    userId: user.id,
    hashedToken: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });
  return { accessToken, refreshToken };
};

/** Deny this session's access tokens until they would have expired anyway. Redis hiccups must not break logout. */
const revokeSessionAccess = async (sessionId: string) => {
  try {
    await redisClient.set(`revoked:sid:${sessionId}`, "1", "EX", accessTokenTtlSeconds());
  } catch (err) {
    logger.error("Could not record revoked session", { err });
  }
};

// The audit trail must never turn a successful action into a failed request.
const audit = (data: Parameters<typeof AuthRepository.createAuditLog>[0]) =>
  Promise.resolve(AuthRepository.createAuditLog(data)).catch((err) =>
    logger.error(`Audit log write failed (${data.action})`, { err })
  );

// ── AUTH SERVICES ─────────────────────────────────────────────

const verifyUserByOTP = async (email: string, otp: string, meta?: Meta) => {
  const user = await AuthRepository.findUserByEmail(email);

  if (!user) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid OTP or email.");
  }

  await consumeOtp(email, otp, "verify");

  if (user.status && user.status !== UserStatus.ACTIVE) {
    throw new ApiError(httpStatus.FORBIDDEN, "Your account is not active.");
  }

  await AuthRepository.verifyUser(user.id);

  const tokens = await startSession(user, meta);

  await audit({
    userId: user.id,
    action: "USER_VERIFIED_AND_LOGGED_IN",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  return tokens;
};

const refreshToken = async (token: string, meta?: Meta) => {
  let decodedToken: any;
  try {
    decodedToken = jwtHelpers.verifyToken(
      token,
      config.jwt.refresh_token_secret as Secret
    );
  } catch (err) {
    throw new ApiError(httpStatus.UNAUTHORIZED, "Invalid or expired token.");
  }

  if (!decodedToken?.id) {
    throw new ApiError(httpStatus.UNAUTHORIZED, "Invalid token payload.");
  }

  const hashedToken = hashToken(token);
  const session = await AuthRepository.findSessionByHashedToken(hashedToken);

  if (!session) {
    // Not a live session. Was it one that was just rotated away?
    const rotated = await AuthRepository.findSessionByPrevHashedToken(hashedToken);

    if (rotated) {
      const ageMs = Date.now() - (rotated.rotatedAt?.getTime() ?? 0);

      // Inside the grace window: a second tab or a retried request. Not an attack. Do not log anyone out;
      // the client just needs to pick up the new cookie and try again.
      if (ageMs <= ROTATION_GRACE_MS) {
        throw new ApiError(httpStatus.UNAUTHORIZED, "Token was just refreshed. Retry with the new token.");
      }

      // Old token replayed well after rotation: real reuse (theft). Kill every session of this user.
      logger.warn(`Security Alert: Refresh token reuse detected for user ${rotated.userId}`);
      await AuthRepository.deleteAllUserSessions(rotated.userId);
      await AuthRepository.bumpTokenVersion(rotated.userId);
      await audit({
        userId: rotated.userId,
        action: "TOKEN_REUSE_DETECTED",
        ipAddress: meta?.ip,
        userAgent: meta?.userAgent,
        details: "A rotated refresh token was replayed after the grace window. All active sessions invalidated.",
      });
      throw new ApiError(
        httpStatus.UNAUTHORIZED,
        "Security alert: Token reuse detected. Please login again."
      );
    }

    // Logged out, password changed, expired and cleaned up, or never existed. Plain 401, no collateral damage.
    throw new ApiError(httpStatus.UNAUTHORIZED, "Session not found. Please login again.");
  }

  if (session.expiresAt < new Date()) {
    await AuthRepository.deleteSession(session.id);
    throw new ApiError(httpStatus.UNAUTHORIZED, "Session expired. Please login again.");
  }

  const { user } = session;

  // A suspended or deleted account must not keep minting tokens.
  if (user.status !== UserStatus.ACTIVE) {
    await AuthRepository.deleteAllUserSessions(user.id);
    await AuthRepository.bumpTokenVersion(user.id);
    throw new ApiError(httpStatus.FORBIDDEN, "Your account is not active.");
  }

  // Role, email and tokenVersion come from the database row, not from the old token.
  const { accessToken, refreshToken: newRefreshToken } = issueTokenPair(user, session.id);

  // Compare-and-swap: of several concurrent requests with the same token, exactly one wins.
  const result = await AuthRepository.rotateSession(
    session.id,
    hashedToken,
    hashToken(newRefreshToken),
    new Date(Date.now() + REFRESH_TOKEN_TTL_MS)
  );

  if (result.count !== 1) {
    throw new ApiError(httpStatus.UNAUTHORIZED, "Token was just refreshed. Retry with the new token.");
  }

  return { accessToken, refreshToken: newRefreshToken };
};

const loginUser = async (email: string, password: string, meta?: Meta) => {
  const userData = await AuthRepository.findUserByEmail(email);

  if (!userData) {
    // Spend the same time as a real check so response time does not reveal which emails exist.
    if (password) await comparePassword(password, await getDummyHash()).catch(() => false);
    throw new ApiError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
  }

  if (userData.status === UserStatus.DELETED) {
    throw new ApiError(403, "Your account has been deleted.");
  }

  if (!password) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Password is required");
  }

  if (!userData.password) {
    // Account created with Google sign-in: there is no password to check.
    await comparePassword(password, await getDummyHash()).catch(() => false);
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      "This account uses Google sign-in. Sign in with Google, or use Forgot password to set a password."
    );
  }

  const isCorrectPassword = await comparePassword(password, userData.password);

  if (!isCorrectPassword) {
    await audit({
      userId: userData.id,
      action: "LOGIN_FAILED_INVALID_PASSWORD",
      ipAddress: meta?.ip,
      userAgent: meta?.userAgent,
    });
    throw new ApiError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
  }

  if (userData.isVerified === false) {
    // issueOtp returns false when a code was sent very recently: do not mail again, answer the same way.
    if ((await issueOtp(userData.email, "verify")) !== false) {
      await emailQueue.add("send-otp", {
        template: "verify-otp",
        to: userData.email,
      });
    }

    return {
      data: { id: userData.id, email: userData.email, role: userData.role },
      message: "Please verify your email with the OTP sent to your email address.",
    };
  }

  const tokens = await startSession(userData, meta);

  await audit({
    userId: userData.id,
    action: "LOGIN_SUCCESS",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  return {
    data: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken },
    message: "Login successful",
  };
};

const getMyProfile = async (email: string) => {
  if (!email) {
    throw new ApiError(httpStatus.UNAUTHORIZED, "Unauthorized");
  }

  const userProfile = await AuthRepository.findUserProfileByEmail(email);

  if (!userProfile) {
    throw new ApiError(httpStatus.NOT_FOUND, "User not found");
  }

  return userProfile;
};

const forgetPassword = async (email: string, meta?: Meta) => {
  const user = await AuthRepository.findUserByEmail(email);

  if (!user) return;

  // Throttled per email: if a code went out a moment ago, send nothing and answer exactly the same.
  if ((await issueOtp(user.email, "reset")) === false) return;

  await emailQueue.add("send-reset-otp", {
    template: "reset-otp",
    to: user.email,
  });
  await audit({
    userId: user.id,
    action: "PASSWORD_RESET_REQUESTED",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });
};

const resetPassword = async (
  payload: { email: string; otp: string; password: string },
  meta?: { ip?: string; userAgent?: string }
) => {
  const user = await AuthRepository.findUserByEmail(payload.email);

  if (!user) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid OTP or email.");
  }

  await consumeOtp(payload.email, payload.otp, "reset");

  const hashedPassword = await hashPassword(payload.password);

  // Update password, delete OTP, and invalidate ALL active sessions
  await Promise.all([
    AuthRepository.updateUserPassword(user.id, hashedPassword),
    AuthRepository.deleteAllUserSessions(user.id),
  ]);

  await AuthRepository.createAuditLog({
    userId: user.id,
    action: "PASSWORD_RESET_COMPLETED",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
    details: "All active sessions revoked following password reset.",
  });
};

const changePassword = async (
  userId: string,
  payload: { oldPassword: string; newPassword: string },
  meta?: { ip?: string; userAgent?: string }
) => {
  const user = await AuthRepository.findUserById(userId);

  if (!user || !user.password) {
    throw new ApiError(httpStatus.NOT_FOUND, "User not found.");
  }

  const isPasswordMatch = await comparePassword(payload.oldPassword, user.password);

  if (!isPasswordMatch) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Incorrect old password.");
  }

  const hashedPassword = await hashPassword(payload.newPassword);

  await Promise.all([
    AuthRepository.updateUserPassword(user.id, hashedPassword),
    AuthRepository.deleteAllUserSessions(user.id),
  ]);

  await AuthRepository.createAuditLog({
    userId: user.id,
    action: "PASSWORD_CHANGED",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });
};
const logOutUser = async (
  userId: string,
  refreshTokenString: string,
  meta?: { ip?: string; userAgent?: string }
) => {
  if (refreshTokenString) {
    const hashedToken = hashToken(refreshTokenString);
    const session = await AuthRepository.findSessionByHashedToken(hashedToken);
    // Only the session's owner may end it (a leaked refresh token string is not enough to log someone else out).
    if (session && session.userId === userId) {
      await AuthRepository.deleteSession(session.id);
      await revokeSessionAccess(session.id);
    }
  }

  await AuthRepository.createAuditLog({
    userId,
    action: "LOGOUT",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });
};

export const AuthServices = {
  startSession,
  verifyUserByOTP,
  refreshToken,
  loginUser,
  logOutUser,
  getMyProfile,
  forgetPassword,
  resetPassword,
  changePassword
};
