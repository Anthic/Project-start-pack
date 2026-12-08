import { normalizeEmail } from "../../../utils/normalizeEmail";
import prisma from "../../../shared/prisma";

// ── USER QUERIES ──────────────────────────────────────────────

const findUserByEmail = (email: string) => {
  return prisma.user.findUnique({
    where: { email: normalizeEmail(email) },
  });
};

const findUserById = (id: string) => {
  return prisma.user.findUnique({
    where: { id },
  });
};

const findUserProfileByEmail = (email: string) => {
  return prisma.user.findUnique({
    where: { email: normalizeEmail(email) },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      image: true,
      email: true,
      role: true,
      isVerified: true,
      privacyPolicyAccepted: true,
      phoneNumber: true,
      dateOfBirth: true,
      address: true,
      createdAt: true,
      updatedAt: true,
      status: true,
    },
  });
};

const updateUserOTP = (
  userId: string,
  otp: string | null,
  otpExpiresAt: Date | null
) => {
  return prisma.user.update({
    where: { id: userId },
    data: { otp, otpExpiresAt },
  });
};

const verifyUser = (userId: string) => {
  return prisma.user.update({
    where: { id: userId },
    data: {
      isVerified: true,
      otp: null,
      otpExpiresAt: null,
    },
  });
};

const updateUserPassword = (userId: string, hashedPassword: string) => {
  return prisma.user.update({
    where: { id: userId },
    // tokenVersion + 1 kills every access token this user still holds.
    data: { password: hashedPassword, tokenVersion: { increment: 1 } },
  });
};

const bumpTokenVersion = (userId: string) => {
  return prisma.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
    select: { id: true },
  });
};

// ── SESSION QUERIES (HASHED TOKEN)───────────────────────────────────────────

const createSession = (data: {
  id?: string;
  userId: string;
  hashedToken: string;
  expiresAt: Date;
  userAgent?: string;
  ipAddress?: string;
}) => {
  return prisma.session.create({ data });
};

const findSessionByHashedToken = (hashedToken: string) => {
  return prisma.session.findUnique({
    where: { hashedToken },
    include: { user: true }, 
  });
};

const findSessionByPrevHashedToken = (prevHashedToken: string) => {
  return prisma.session.findUnique({
    where: { prevHashedToken },
    select: { id: true, userId: true, rotatedAt: true },
  });
};

/**
 * Atomic rotation (compare-and-swap): only succeeds if the session still holds `oldHashedToken`.
 * Two requests racing with the same token: exactly one gets count === 1.
 */
const rotateSession = (
  sessionId: string,
  oldHashedToken: string,
  newHashedToken: string,
  newExpiresAt: Date
) => {
  return prisma.session.updateMany({
    where: { id: sessionId, hashedToken: oldHashedToken },
    data: {
      hashedToken: newHashedToken,
      prevHashedToken: oldHashedToken,
      rotatedAt: new Date(),
      expiresAt: newExpiresAt,
    },
  });
};

const deleteSession = (sessionId: string) => {
  // deleteMany: deleting a session that is already gone (double logout, race) is not an error.
  return prisma.session.deleteMany({
    where: { id: sessionId },
  });
};

const deleteAllUserSessions = (userId: string) => {
  return prisma.session.deleteMany({
    where: { userId },
  });
};

const updateSessionToken = (sessionId: string, newHashedToken: string, newExpiresAt: Date) => {
  return prisma.session.update({
    where: { id: sessionId },
    data: { 
      hashedToken: newHashedToken,
      expiresAt: newExpiresAt,
     },
  });
};



const createAuditLog = async (data: {
  userId?: string;
  action: string;
  ipAddress?: string;
  userAgent?: string;
  details?: string;
}) => {
  // Transaction ছাড়া সরাসরি insert করতে পারি
  return prisma.auditLog.create({
    data,
  });
};

export const AuthRepository = {
  // User
  findUserByEmail,
  findUserById,
  findUserProfileByEmail,
  updateUserOTP,
  verifyUser,
  updateUserPassword,
  bumpTokenVersion,
  // Session
  createSession,
  findSessionByHashedToken,
  findSessionByRefreshToken: findSessionByHashedToken,
  findSessionByPrevHashedToken,
  rotateSession,
  deleteSession,
  deleteAllUserSessions,
  updateSessionToken,
  //audit
  createAuditLog
};
