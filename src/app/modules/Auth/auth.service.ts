import { UserStatus } from "@prisma/client";
import * as crypto from "crypto";
import httpStatus from "http-status";
import { Secret } from "jsonwebtoken";
import config from "../../../config";
import { emailQueue } from "../../../config/queue";
import redisClient from "../../../config/redis";
import { otpEmail } from "../../../emails/otpEmail";
import ApiError from "../../../errors/ApiErrors";
import { jwtHelpers } from "../../../utils/jwtHelpers";
import { comparePassword, hashPassword } from "../../../utils/passwordHelpers";
import { AuthRepository } from "./auth.repository";
import { hashToken } from "../../../utils/tokenHelpers";
import logger from "../../../utils/logger";

// ── HELPERS ───────────────────────────────────────────────────

const generateSecureOTP = (): string => {
  return crypto.randomInt(100000, 999999).toString();
};

const isOTPValid = (inputOTP: string, storedOTP: string): boolean => {
  if (inputOTP.length !== storedOTP.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(inputOTP),
    Buffer.from(storedOTP)
  );
};



const storeOTPInRedis = async (email: string, otp: string): Promise<void> => {
  const key = `otp:${email}`;
  await redisClient.set(key, otp, "EX", 300); 
};

const getOTPFromRedis = async (email: string): Promise<string | null> => {
  return redisClient.get(`otp:${email}`);
};

const deleteOTPFromRedis = async (email: string): Promise<void> => {
  await redisClient.del(`otp:${email}`);
};

// ── AUTH SERVICES ─────────────────────────────────────────────

const verifyUserByOTP = async (email: string, otp: string,meta?: { ip?: string; userAgent?: string }) => {
  const user = await AuthRepository.findUserByEmail(email);

  if (!user) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid OTP or email.");
  }

  const storedOTP = await getOTPFromRedis(email);

  let isValid = false;
  if (storedOTP) {
    isValid = isOTPValid(otp, storedOTP);
  } else if (user.otp && user.otpExpiresAt && new Date(user.otpExpiresAt) > new Date()) {
    isValid = isOTPValid(otp, user.otp);
  } else {
    throw new ApiError(httpStatus.BAD_REQUEST, "OTP has expired.");
  }

  if (!isValid) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid OTP or email.");
  }

  await Promise.all([
    AuthRepository.verifyUser(user.id),
    deleteOTPFromRedis(email),
  ]);

  const accessToken = jwtHelpers.generateToken(
    { id: user.id, email: user.email, role: user.role },
    config.jwt.jwt_secret as Secret,
    config.jwt.expires_in as string
  );

  const refreshToken = jwtHelpers.generateToken(
    { id: user.id, email: user.email, role: user.role },
    config.jwt.refresh_token_secret as Secret,
    config.jwt.refresh_token_expires_in as string
  );

const hashedToken = hashToken(refreshToken)
const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  await AuthRepository.createSession({
    userId: user.id,
    hashedToken,
    expiresAt,
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  await AuthRepository.createAuditLog({
    userId: user.id,
    action: "USER_VERIFIED_AND_LOGGED_IN",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  return { accessToken, refreshToken };
};

const refreshToken = async (
  token: string,
  meta?: { ip?: string; userAgent?: string }
) => {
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

  // ⚠️ REUSE DETECTION: Token is valid JWT but session not found in DB
  // This means the token was already rotated and used previously (potential theft/replay attack)!
  if (!session) {
    logger.warn(`Security Alert: Refresh token reuse detected for user ${decodedToken.id}`);
    
    // Nuclear option: Invalidate ALL active sessions for this user
    await AuthRepository.deleteAllUserSessions(decodedToken.id);

    await AuthRepository.createAuditLog({
      userId: decodedToken.id,
      action: "TOKEN_REUSE_DETECTED",
      ipAddress: meta?.ip,
      userAgent: meta?.userAgent,
      details: "A revoked or rotated refresh token was used. All active sessions invalidated.",
    });

    throw new ApiError(
      httpStatus.UNAUTHORIZED,
      "Security alert: Token reuse detected. Please login again."
    );
  }

  // Check session expiration
  if (session.expiresAt < new Date()) {
    await AuthRepository.deleteSession(session.id);
    throw new ApiError(httpStatus.UNAUTHORIZED, "Session expired. Please login again.");
  }

  const { user } = session;

  // Generate NEW Access Token AND NEW Refresh Token (Rotation)
  const newAccessToken = jwtHelpers.generateToken(
    { id: user.id, email: user.email, role: user.role },
    config.jwt.jwt_secret as Secret,
    config.jwt.expires_in as string
  );

  const newRefreshToken = jwtHelpers.generateToken(
    { id: user.id, email: user.email, role: user.role },
    config.jwt.refresh_token_secret as Secret,
    config.jwt.refresh_token_expires_in as string
  );

  const newHashedToken = hashToken(newRefreshToken);
  const newExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  // Update session with new hashed token
  await AuthRepository.updateSessionToken(session.id, newHashedToken, newExpiresAt);

  return {
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  };
};


const loginUser = async (
  email: string,
  password: string,
  meta?: { ip?: string; userAgent?: string }
) => {
  const userData = await AuthRepository.findUserByEmail(email);

  if (!userData) {
    throw new ApiError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
  }

  if (userData.status === UserStatus.DELETED) {
    throw new ApiError(403, "Your account has been deleted.");
  }

  if (!password || !userData?.password) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Password is required");
  }

  const isCorrectPassword = await comparePassword(password, userData.password);

   if (!isCorrectPassword) {
    await AuthRepository.createAuditLog({
      userId: userData.id,
      action: "LOGIN_FAILED_INVALID_PASSWORD",
      ipAddress: meta?.ip,
      userAgent: meta?.userAgent,
    });
    throw new ApiError(httpStatus.UNAUTHORIZED, "Invalid email or password.");
  }

  if (userData.isVerified === false) {
    const randomOtp = generateSecureOTP();
    await storeOTPInRedis(userData.email, randomOtp);

    await emailQueue.add("send-otp", {
      subject: "Verify Your Account",
      to: userData.email,
      html: otpEmail(randomOtp),
    });

    return {
      data: { id: userData.id, email: userData.email, role: userData.role },
      message: "Please verify your email with the OTP sent to your email address.",
    };
  }

  const accessToken = jwtHelpers.generateToken(
    { id: userData.id, email: userData.email, role: userData.role },
    config.jwt.jwt_secret as Secret,
    config.jwt.expires_in as string
  );

  const refreshToken = jwtHelpers.generateToken(
    { id: userData.id, email: userData.email, role: userData.role },
    config.jwt.refresh_token_secret as Secret,
    config.jwt.refresh_token_expires_in as string
  );

  const hashedToken = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await AuthRepository.createSession({
    userId: userData.id,
    hashedToken,
    expiresAt,
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  await AuthRepository.createAuditLog({
    userId: userData.id,
    action: "LOGIN_SUCCESS",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  return {
    data: { accessToken, refreshToken },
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

const forgetPassword = async (email: string,meta?: { ip?: string; userAgent?: string }) => {
  const user = await AuthRepository.findUserByEmail(email);

  if (!user) return;

  const randomOtp = generateSecureOTP();


  await storeOTPInRedis(email, randomOtp);


  await emailQueue.add("send-reset-otp", {
    subject: "Password Reset OTP",
    to: user.email,
    html: otpEmail(randomOtp),
  });
    await AuthRepository.createAuditLog({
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

  const storedOTP = await getOTPFromRedis(payload.email);

  if (!storedOTP) {
    throw new ApiError(httpStatus.BAD_REQUEST, "OTP has expired.");
  }

  if (!isOTPValid(payload.otp, storedOTP)) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid OTP or email.");
  }

  const hashedPassword = await hashPassword(payload.password);

  // Update password, delete OTP, and invalidate ALL active sessions
  await Promise.all([
    AuthRepository.updateUserPassword(user.id, hashedPassword),
    deleteOTPFromRedis(payload.email),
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
    if (session) {
      await AuthRepository.deleteSession(session.id);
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
  verifyUserByOTP,
  refreshToken,
  loginUser,
  logOutUser,
  getMyProfile,
  forgetPassword,
  resetPassword,
  changePassword
};
