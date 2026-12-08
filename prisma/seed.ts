import { PrismaClient, UserRole, UserStatus } from "@prisma/client";
import * as bcrypt from "bcrypt";
import dotenv from "dotenv";
import path from "path";

// Load environment variables
dotenv.config({ path: path.join(__dirname, "../.env") });

const prisma = new PrismaClient();

async function main() {
  console.log("\n Starting Database Seeding...\n");

  // No fallback credentials: refuse to seed without explicit values.
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error("Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD before seeding.");
  }
  if (process.env.NODE_ENV === "production" && password.length < 16) {
    throw new Error("SUPER_ADMIN_PASSWORD must be at least 16 characters in production.");
  }

  const hashedPassword = await bcrypt.hash(password, 12);

  // Idempotent: an existing admin is left untouched.
  const admin = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      firstName: "Super",
      lastName: "Admin",
      email,
      password: hashedPassword,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
      isVerified: true,
      privacyPolicyAccepted: true,
    },
  });
  console.log(`Super Admin ready: ${admin.email}`);
}

main()
  .catch((e) => {
    console.error(" Seeding failed with error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
