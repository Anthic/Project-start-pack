import { Prisma, UserStatus } from "@prisma/client";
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
import { forget } from "../../../utils/ttlCache";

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

// A 6-digit code has only a million possibilities, so it may be guessed only a few times. After
// MAX_OTP_FAILURES wrong tries the code is destroyed and a new one has to be requested. This is
// counted per email address, so it also holds when the guesses come from many IP addresses.
const MAX_OTP_FAILURES = 5;
const otpFailKey = (email: string) => `otp_fail:${email}`;

const tooManyOtpFailures = async (email: string): Promise<boolean> => {
  try {
    const n = Number(await redisClient.get(otpFailKey(email)));
    return n >= MAX_OTP_FAILURES;
  } catch {
    return false; // Redis down: the code itself cannot be read either, so nothing to protect
  }
};

const recordOtpFailure = async (email: string): Promise<void> => {
  try {
    const n = await redisClient.incr(otpFailKey(email));
    if (n === 1) await redisClient.expire(otpFailKey(email), 300);
    if (n >= MAX_OTP_FAILURES) await deleteOTPFromRedis(email);
  } catch {
    // best effort
  }
};

const clearOtpFailures = async (email: string): Promise<void> => {
  try {
    await redisClient.del(otpFailKey(email));
  } catch {
    // best effort
  }
};

const TOO_MANY_ATTEMPTS = "Too many wrong codes. Please request a new code.";

// ── AUTH SERVICES ─────────────────────────────────────────────

const verifyUserByOTP = async (email: string, otp: string,meta?: { ip?: string; userAgent?: string }) => {
  const user = await AuthRepository.findUserByEmail(email);

  if (!user) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid OTP or email.");
  }

  if (await tooManyOtpFailures(email)) {
    throw new ApiError(httpStatus.TOO_MANY_REQUESTS, TOO_MANY_ATTEMPTS);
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
    await recordOtpFailure(email);
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid OTP or email.");
  }

  await Promise.all([
    AuthRepository.verifyUser(user.id),
    deleteOTPFromRedis(email),
    clearOtpFailures(email),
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
    await storeOTPInRedis(userData.email.toLowerCase(), randomOtp);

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
    // The role tells the website where to send the person: admins to the dashboard, customers
    // to their account page. Nothing secret is in here.
    data: {
      accessToken,
      refreshToken,
      user: {
        id: userData.id,
        email: userData.email,
        firstName: userData.firstName,
        lastName: userData.lastName,
        role: userData.role,
      },
    },
    message: "Login successful",
  };
};

interface IRegisterCustomer {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  phoneNumber?: string;
  country?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  mailingListOptIn?: boolean;
}

// A customer account made at checkout ("create an account for faster checkout"). It is a normal
// USER account: it can never reach the admin dashboard, which only accepts role ADMIN.
const registerCustomer = async (
  payload: IRegisterCustomer,
  meta?: { ip?: string; userAgent?: string }
) => {
  const exists = () =>
    new ApiError(
      httpStatus.CONFLICT,
      "An account with this email already exists. Please log in."
    );

  if (await AuthRepository.findUserByEmail(payload.email)) throw exists();

  const { password, ...profile } = payload;
  const hashedPassword = await hashPassword(password);

  let user;
  try {
    user = await AuthRepository.createCustomer({ ...profile, password: hashedPassword });
  } catch (err) {
    // Two sign-ups for the same address at the same moment.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw exists();
    }
    throw err;
  }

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

  await AuthRepository.createSession({
    userId: user.id,
    hashedToken: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  await AuthRepository.createAuditLog({
    userId: user.id,
    action: "CUSTOMER_REGISTERED",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });

  return { accessToken, refreshToken };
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

interface IUpdateProfile {
  firstName?: string;
  lastName?: string;
  phoneNumber?: string | null;
  country?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  mailingListOptIn?: boolean;
}

// A customer edits their own details. Only the fields in IUpdateProfile can change: email, role,
// status and password are deliberately not in the list.
const updateMyProfile = async (userId: string, payload: IUpdateProfile) => {
  const user = await AuthRepository.updateProfile(userId, payload);

  if (payload.mailingListOptIn === true) {
    await AuthRepository.subscribeToMailingList(user.email, user.firstName, user.lastName);
  } else if (payload.mailingListOptIn === false) {
    await AuthRepository.unsubscribeFromMailingList(user.email);
  }
  return AuthRepository.findUserProfileByEmail(user.email);
};

const forgetPassword = async (email: string,meta?: { ip?: string; userAgent?: string }) => {
  const user = await AuthRepository.findUserByEmail(email);

  if (!user) return;

  // One code mail per minute per address, so the form cannot be used to flood someone's inbox.
  try {
    const first = await redisClient.set(`otp_cooldown:${email}`, "1", "EX", 60, "NX");
    if (first === null) return;
  } catch {
    // best effort: without Redis the code cannot be stored anyway
  }

  const randomOtp = generateSecureOTP();

  await storeOTPInRedis(email, randomOtp);
  await clearOtpFailures(email);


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

  if (await tooManyOtpFailures(payload.email)) {
    throw new ApiError(httpStatus.TOO_MANY_REQUESTS, TOO_MANY_ATTEMPTS);
  }

  const storedOTP = await getOTPFromRedis(payload.email);

  if (!storedOTP) {
    throw new ApiError(httpStatus.BAD_REQUEST, "OTP has expired.");
  }

  if (!isOTPValid(payload.otp, storedOTP)) {
    await recordOtpFailure(payload.email);
    throw new ApiError(httpStatus.BAD_REQUEST, "Invalid OTP or email.");
  }

  const hashedPassword = await hashPassword(payload.password);

  // Update password, delete OTP, and invalidate ALL active sessions
  await Promise.all([
    AuthRepository.updateUserPassword(user.id, hashedPassword),
    deleteOTPFromRedis(payload.email),
    clearOtpFailures(payload.email),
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
const changeEmail = async (
  userId: string,
  payload: { currentPassword: string; newEmail: string },
  meta?: { ip?: string; userAgent?: string }
) => {
  const user = await AuthRepository.findUserById(userId);

  if (!user || !user.password) {
    throw new ApiError(httpStatus.NOT_FOUND, "User not found.");
  }

  const isPasswordMatch = await comparePassword(payload.currentPassword, user.password);
  if (!isPasswordMatch) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Incorrect password.");
  }

  const newEmail = payload.newEmail.trim().toLowerCase();
  if (newEmail === user.email.toLowerCase()) {
    throw new ApiError(httpStatus.BAD_REQUEST, "That is already your email address.");
  }

  const taken = await AuthRepository.findUserByEmail(newEmail);
  if (taken && taken.id !== user.id) {
    throw new ApiError(httpStatus.CONFLICT, "That email address is already in use.");
  }

  try {
    await AuthRepository.updateUserEmail(user.id, newEmail);
  } catch (error) {
    // Two people claiming the same address at once: the unique index decides.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ApiError(httpStatus.CONFLICT, "That email address is already in use.");
    }
    throw error;
  }

  // The old address must stop working everywhere, so every session is revoked and the
  // short-lived auth cache for the old address is dropped.
  await AuthRepository.deleteAllUserSessions(user.id);
  forget(`auth:${user.email}`);

  await AuthRepository.createAuditLog({
    userId: user.id,
    action: "EMAIL_CHANGED",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
    details: `Sign-in email changed from ${user.email} to ${newEmail}. All sessions revoked.`,
  });
};

// Signing out must work even when the short-lived access token has already run out, otherwise the
// refresh cookie would survive and the next page load would quietly sign the person back in. So
// the session is found from the refresh token itself.
const logOutUser = async (
  refreshTokenString: string | undefined,
  meta?: { ip?: string; userAgent?: string }
) => {
  if (!refreshTokenString) return;

  const session = await AuthRepository.findSessionByHashedToken(hashToken(refreshTokenString));
  if (!session) return;

  await AuthRepository.deleteSession(session.id);
  await AuthRepository.createAuditLog({
    userId: session.userId,
    action: "LOGOUT",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  });
};

export const AuthServices = {
  verifyUserByOTP,
  refreshToken,
  loginUser,
  registerCustomer,
  logOutUser,
  changeEmail,
  getMyProfile,
  updateMyProfile,
  forgetPassword,
  resetPassword,
  changePassword
};
