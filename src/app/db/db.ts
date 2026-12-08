import { UserRole } from "@prisma/client";
import config from "../../config";
import prisma from "../../shared/prisma";
import logger from "../../utils/logger";
import { hashPassword } from "../../utils/passwordHelpers";

/**
 * Creates the first admin from SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD.
 * - No defaults: if either variable is missing, nothing is created.
 * - upsert with `update: {}` is atomic, so two replicas booting together cannot crash on a duplicate key.
 * - An existing admin is never modified (password changes go through the normal flows).
 */
export const initiateSuperAdmin = async () => {
  const { email, password } = config.super_admin;

  if (!email || !password) {
    logger.info("SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASSWORD not set: skipping admin bootstrap.");
    return;
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) return;

  const hashedPassword = await hashPassword(password);

  await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      firstName: "Super",
      lastName: "Admin",
      email,
      password: hashedPassword,
      role: UserRole.ADMIN,
      isVerified: true,
      privacyPolicyAccepted: true,
    },
  });

  logger.info("Super admin created.");
};