import { UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import prisma from "../../shared/prisma";
import config from "../../config";

export const initiateSuperAdmin = async () => {
  const payload = {
    firstName: "Super",
    lastName: "Admin",
    email: config.super_admin.email,
    password: config.super_admin.password,
    role: UserRole.ADMIN,
    isVerified: true,
  };

  const existingSuperAdmin = await prisma.user.findUnique({
    where: { email: payload.email },
  });

  if (existingSuperAdmin) {
    return;
  }

  await prisma.$transaction(async (TransactionClient) => {
    const hashedPassword: string = await bcrypt.hash(payload.password, 12);

    await TransactionClient.user.create({
      data: {
        firstName: payload.firstName,
        lastName: payload?.lastName,
        email: payload.email,
        password: hashedPassword,
        role: payload.role,
        isVerified: payload.isVerified,
      },
    });
  });
};
