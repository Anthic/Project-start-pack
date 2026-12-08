import { User, UserRole, UserStatus } from "@prisma/client";
import httpStatus from "http-status";
import ApiError from "../../../errors/ApiErrors";
import { IPaginationOptions } from "../../../interfaces/paginations";
import prisma from "../../../shared/prisma";
import { paginationHelpers } from "../../../utils/paginationHelper";
import { hashPassword } from "../../../utils/passwordHelpers";
import { TUser } from "./user.interface";
import { emailQueue } from "../../../config/queue";
import { normalizeEmail } from "../../../utils/normalizeEmail";
import { clearOtp, issueOtp } from "../../../utils/otpStore";
import logger from "../../../utils/logger";
import { verifyGoogleIdToken } from "../../../helpers/socialAuth/googleVerifier";
import { AuthRepository } from "../Auth/auth.repository";
import { AuthServices } from "../Auth/auth.service";
import redisClient from "../../../config/redis";

/** One "you already have an account" email per address per hour, so the form cannot be used to mail-bomb. */
const notifyAccountExists = async (email: string) => {
  try {
    const first = await redisClient.set(`acct-exists:${email}`, "1", "EX", 3600, "NX");
    if (first === "OK") {
      await emailQueue.add("account-exists", { template: "account-exists", to: email });
    }
  } catch (err) {
    logger.error("Could not queue account-exists email", { err });
  }
};

const createUser = async (payload: TUser) => {
  if (!payload?.password) {
    throw new ApiError(httpStatus.BAD_REQUEST, "Password is required");
  }

  if (payload.password.length < 8) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      "Password must be at least 8 characters long"
    );
  }

   if (!payload.privacyPolicyAccepted) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      "You must accept the privacy policy to register"
    );
  }

  const email = normalizeEmail(payload.email);

  // Hash BEFORE looking the email up, so a taken address costs the same time as a free one.
  const hashedPassword = await hashPassword(payload.password);

  const existing = await prisma.user.findUnique({
    where: { email },
  });

  // An account that was registered with a password but never verified is NOT proof of ownership.
  // Letting it block the email would let anybody squat on someone else's address, so the next
  // registration simply takes it over: the new password replaces the old one, and only whoever
  // can read the mailbox can finish with the OTP.
  const isTakeoverable =
    !!existing &&
    existing.isVerified === false &&
    !existing.provider &&
    (!existing.status || existing.status === UserStatus.ACTIVE);

  if (existing && !isTakeoverable) {
    // Do not reveal that the address is taken (that would let anyone probe who has an account).
    // Answer exactly like a successful registration, and tell the real owner by email instead.
    await notifyAccountExists(email);
    return { email };
  }

  let user;
  try {
    user = existing
      ? await prisma.user.update({
          where: { id: existing.id },
          data: {
            firstName: payload.firstName,
            lastName: payload.lastName,
            password: hashedPassword,
            privacyPolicyAccepted: payload.privacyPolicyAccepted,
          },
        })
      : await prisma.user.create({
          data: {
            firstName: payload.firstName,
            lastName: payload.lastName,
            email,
            password: hashedPassword,
            role: UserRole.USER,
            privacyPolicyAccepted: payload.privacyPolicyAccepted,
          },
        });
  } catch (err) {
    // Two registrations for the same email at the same instant: the database unique index decides.
    if ((err as { code?: string })?.code === "P2002") {
      await notifyAccountExists(email);
      return { email };
    }
    throw err;
  }

  // The code is kept only as an HMAC in Redis; the worker reads the plaintext once to email it.
  // issueOtp returns false when a code went out a moment ago: then do not mail again.
  if ((await issueOtp(user.email, "verify")) !== false) {
    await emailQueue.add("send-otp", { template: "verify-otp", to: user.email });
  }

  // Same shape as the "already registered" answer above, on purpose.
  return { email: user.email };
};

const createSocialUser = async (
  payload: { provider: "google"; idToken: string },
  meta?: { ip?: string; userAgent?: string }
) => {
  // 1. Prove who the caller is. The email comes ONLY from the verified token.
  const identity = await verifyGoogleIdToken(payload.idToken);

  const nameParts = identity.name.split(" ");

  // 2. Find the account: first by Google's stable id (`sub`), then by the verified email, else create it.
  //    The email upsert is atomic, so two first-time logins cannot race into duplicate accounts.
  let user: User | null = identity.sub
    ? await prisma.user.findUnique({ where: { googleId: identity.sub } })
    : null;

  if (!user) {
    user = await prisma.user.upsert({
      where: { email: identity.email },
      update: {},
      create: {
        firstName: nameParts[0],
        lastName: nameParts.slice(1).join(" ") || undefined,
        email: identity.email,
        image: identity.picture,
        role: UserRole.USER,
        isVerified: true,
        provider: "google",
        googleId: identity.sub,
        privacyPolicyAccepted: true,
      },
    });

    if (identity.sub) {
      // The email now belongs to an account that is already tied to a DIFFERENT Google account: refuse.
      if (user.googleId && user.googleId !== identity.sub) {
        throw new ApiError(
          httpStatus.FORBIDDEN,
          "This email is already linked to a different Google account."
        );
      }
      // Existing account found by email (password account, or created before googleId existed): link it.
      if (!user.googleId) {
        await prisma.user.update({ where: { id: user.id }, data: { googleId: identity.sub } });
        user = { ...user, googleId: identity.sub };
      }
    }
  }

  if (user.status !== UserStatus.ACTIVE) {
    throw new ApiError(httpStatus.FORBIDDEN, "Your account is not active");
  }

  // 3. Pre-hijacking guard: someone may have registered this email with a password they chose
  //    but never verified it. Now the real owner proved the email, so that password must die.
  if (user.password && !user.isVerified) {
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { password: null, isVerified: true, otp: null, otpExpiresAt: null },
      }),
      prisma.session.deleteMany({ where: { userId: user.id } }),
    ]);
    await clearOtp(user.email);
    user = { ...user, password: null, isVerified: true };
  }

  // 4. Issue tokens (tied to a session id) and store only the hash of the refresh token.
  const { accessToken, refreshToken } = await AuthServices.startSession(user, meta);

  // The audit write must never fail the login after the session exists.
  AuthRepository.createAuditLog({
    userId: user.id,
    action: "SOCIAL_LOGIN_GOOGLE",
    ipAddress: meta?.ip,
    userAgent: meta?.userAgent,
  }).catch((err) => logger.error("Audit log write failed (SOCIAL_LOGIN_GOOGLE)", { err }));

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
      image: user.image,
    },
  };
};

const updateUser = async (payload: Partial<TUser>, userId: string) => {
  if (!userId) {
    throw new ApiError(httpStatus.BAD_REQUEST, "User ID is required");
  }


  const safeUpdateData = {
    firstName: payload.firstName,
    lastName: payload.lastName,
    phoneNumber: payload.phoneNumber,
    dateOfBirth: payload.dateOfBirth,
    address: payload.address,
    image: payload.image,
  };


  const filteredData = Object.fromEntries(
    Object.entries(safeUpdateData).filter(([_, v]) => v !== undefined)
  );

  const before = filteredData.image
    ? await prisma.user.findUnique({ where: { id: userId }, select: { image: true } })
    : null;

  const updatedUser = await prisma.user.update({
    where: { id: userId },
    data: filteredData,
  });

  return {
    previousImage: before?.image ?? null,
    id: updatedUser.id,
    firstName: updatedUser.firstName,
    lastName: updatedUser.lastName,
    email: updatedUser.email,
    role: updatedUser.role,
    image: updatedUser.image,
    phoneNumber: updatedUser.phoneNumber,
    dateOfBirth: updatedUser.dateOfBirth,
    address: updatedUser.address,
  };
};

const allUsers = async (
  filters: {
    searchTerm?: string;
  },
  options: IPaginationOptions
) => {
  const { limit, page, skip, sortBy, sortOrder } =
    paginationHelpers.calculatePagination(options);
  const { searchTerm } = filters;

  const andConditions: any[] = [];

  if (searchTerm) {
    andConditions.push({
      OR: [
        { firstName: { contains: searchTerm, mode: "insensitive" } },
        { lastName: { contains: searchTerm, mode: "insensitive" } },
        { email: { contains: searchTerm, mode: "insensitive" } },
      ],
    });
  }

  const whereConditions =
    andConditions.length > 0 ? { AND: andConditions } : {};

   const [users, total] = await prisma.$transaction([
    prisma.user.findMany({
      where: {
        ...whereConditions,
        role: UserRole.USER,
        status: { not: UserStatus.DELETED },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        image: true,
        phoneNumber: true,
        createdAt: true,
        updatedAt: true,
        isVerified: true,
        status: true,
      },
      skip,
      take: limit,
      orderBy:
        sortBy && sortOrder ? { [sortBy]: sortOrder } : { createdAt: "desc" },
    }),
    prisma.user.count({
      where: {
        ...whereConditions,
        role: UserRole.USER,
        status: { not: UserStatus.DELETED },
      },
    }),
  ]);

  return { meta: { page, limit, total }, data: users };
};

const updateStatus = async (userId: string, status: UserStatus, actorId?: string) => {
  if (!userId) {
    throw new ApiError(httpStatus.BAD_REQUEST, "User ID is required");
  }
  if (actorId && actorId === userId) {
    throw new ApiError(httpStatus.BAD_REQUEST, "You cannot change your own account status.");
  }
  const existingUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!existingUser) {
    throw new ApiError(httpStatus.NOT_FOUND, "User not found");
  }
  if (existingUser.role === UserRole.ADMIN) {
    throw new ApiError(httpStatus.FORBIDDEN, "Admin accounts cannot be suspended or deleted here.");
  }

  const user = await prisma.user.update({
    where: { id: userId },
    // A suspended/deleted account also loses every access token it still holds (tokenVersion + 1).
    data: status === UserStatus.ACTIVE ? { status } : { status, tokenVersion: { increment: 1 } },
  });

  // A suspended or deleted account is signed out everywhere right away.
  if (status !== UserStatus.ACTIVE) {
    await prisma.session.deleteMany({ where: { userId } });
  }

  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role,
    status: user.status,
  };
};

export const UserService = {
  createUser,
  createSocialUser,
  updateUser,
  allUsers,
  updateStatus,
};
