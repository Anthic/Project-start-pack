import { PrismaClient, UserRole, UserStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import path from "path";

// Load environment variables
dotenv.config({ path: path.join(__dirname, "../.env") });

const prisma = new PrismaClient();

async function main() {
  console.log("\n Starting Database Seeding...\n");

  const superAdminEmail = process.env.SUPER_ADMIN_EMAIL || "superadmin@yopmail.com";
  const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD || "SuperAdmin@123456";

  const hashedSuperAdminPassword = await bcrypt.hash(superAdminPassword, 12);

  // 1. Seed Super Admin (Idempotent using upsert)
  const superAdmin = await prisma.user.upsert({
    where: { email: superAdminEmail },
    update: {},
    create: {
      firstName: "Super",
      lastName: "Admin",
      email: superAdminEmail,
      password: hashedSuperAdminPassword,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
      isVerified: true,
      privacyPolicyAccepted: true,
    },
  });
  console.log(`✅ [1/2] Super Admin Ready: ${superAdmin.email}`);

  // 2. Seed System Admin
  const admin = await prisma.user.upsert({
    where: { email: "admin@starter.com" },
    update: {},
    create: {
      firstName: "System",
      lastName: "Admin",
      email: "admin@starter.com",
      password: hashedSuperAdminPassword,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
      isVerified: true,
      privacyPolicyAccepted: true,
    },
  });
  console.log(`✅ [2/2] System Admin Ready: ${admin.email}`);

}

main()
  .catch((e) => {
    console.error(" Seeding failed with error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });