import prisma from "../../../shared/prisma";

// ── USER QUERIES ──────────────────────────────────────────────

// Email addresses are not case sensitive. A login typed as "Admin@Shop.com" must find the account
// stored as "admin@shop.com" (and the other way round), otherwise the same person could own two
// accounts or be locked out of the one they have.
const findUserByEmail = (email: string) => {
  return prisma.user.findFirst({
    where: { email: { equals: email.trim(), mode: "insensitive" } },
  });
};

const findUserById = (id: string) => {
  return prisma.user.findUnique({
    where: { id },
  });
};

const findUserProfileByEmail = (email: string) => {
  return prisma.user.findUnique({
    where: { email },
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
      country: true,
      city: true,
      state: true,
      postalCode: true,
      mailingListOptIn: true,
      createdAt: true,
      updatedAt: true,
      status: true,
    },
  });
};

const updateProfile = (
  userId: string,
  data: {
    firstName?: string;
    lastName?: string;
    phoneNumber?: string | null;
    country?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
    mailingListOptIn?: boolean;
  }
) => {
  return prisma.user.update({ where: { id: userId }, data });
};

const subscribeToMailingList = (email: string, firstName: string, lastName: string | null) => {
  return prisma.mailingListSubscriber.upsert({
    where: { email: email.toLowerCase() },
    update: { firstName, lastName },
    create: { email: email.toLowerCase(), firstName, lastName, source: "account" },
  });
};

const unsubscribeFromMailingList = (email: string) => {
  return prisma.mailingListSubscriber.deleteMany({ where: { email: email.toLowerCase() } });
};

const createCustomer = (data: {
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
}) => {
  return prisma.user.create({
    // Role is fixed here, never taken from the request.
    data: { ...data, role: "USER", isVerified: true },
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

const updateUserEmail = (userId: string, email: string) => {
  return prisma.user.update({
    where: { id: userId },
    data: { email },
  });
};

const updateUserPassword = (userId: string, hashedPassword: string) => {
  return prisma.user.update({
    where: { id: userId },
    data: { password: hashedPassword },
  });
};

// ── SESSION QUERIES (HASHED TOKEN)───────────────────────────────────────────

const createSession = (data: {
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

const deleteSession = (sessionId: string) => {
  return prisma.session.delete({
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
  updateUserEmail,
  findUserById,
  findUserProfileByEmail,
  createCustomer,
  updateProfile,
  subscribeToMailingList,
  unsubscribeFromMailingList,
  updateUserOTP,
  verifyUser,
  updateUserPassword,
  // Session
  createSession,
  findSessionByHashedToken,
  findSessionByRefreshToken: findSessionByHashedToken,
  deleteSession,
  deleteAllUserSessions,
  updateSessionToken,
  //audit
  createAuditLog
};
