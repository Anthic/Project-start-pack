import { PrismaClient, SubdivisionType, UserRole, UserStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import path from "path";

// Load environment variables
dotenv.config({ path: path.join(__dirname, "../.env") });

const prisma = new PrismaClient();

// ─── 6 OFFICIAL GALEXIS SHOP CATEGORIES (SYNCED WITH FRONTEND ROUTES & CLIENT DOCS) ───
const galexisCategories = [
  // Subdivision 1: WORKSHOP AND SEMINAR RECORDINGS
  {
    name: "Living your Magical Life Seminars (Videos)",
    slug: "living-your-magical-life-videos",
    subdivision: SubdivisionType.WORKSHOP_AND_SEMINARS,
    subtitle: "The Foundational Core Pieces of Shadow Work, Expanding Self-Awareness, and Manifesting",
    description:
      "Heal your Past, upgrade your Present, and craft a great future with these videos that Galexis recommends these for everyone, as they work great for beginners and advanced metaphysicians alike. Do one or more in any order.",
    imageUrl: "/images/Living Your Magical Life Videos-1.png",
    displayOrder: 1,
  },
  {
    name: "The Magical Money Manifestation Seminar (Videos)",
    slug: "magical-money-manifestation",
    subdivision: SubdivisionType.WORKSHOP_AND_SEMINARS,
    subtitle: "A Five Part Series on Consciously Creating Prosperity",
    description:
      "Connect with the vibration of money, work with the Spirit of Money and the Collective, create financial channels through which to receive your abundance, build momentum and overcome money challenges, step into a greater wealth identity to attract more money opportunities to you, and align your spiritual path with your financial path. We suggest you watch these in order for greatest integration.",
    imageUrl: "/images/Living Your Magical Life Videos-2.png",
    displayOrder: 2,
  },
  {
    name: "Living Your Magical Life Seminars (Audio)",
    slug: "living-your-magical-life-audio",
    subdivision: SubdivisionType.WORKSHOP_AND_SEMINARS,
    subtitle:
      "Focused Looks into Self Awareness, Personal Freedom, and Empowerment Strategies for Daily Life, building on the Foundation",
    description:
      "Galexis gives more concentrated in-depth information and detail on specific focuses to overcome challenges, manifest brilliantly, and become your more illuminated divine self. Varying in length from 3 hours to full weekends, they all include discourse, Q&A, and an integrative meditation.",
    imageUrl: "/images/wrokshop.png",
    displayOrder: 3,
  },

  // Subdivision 2: LIVE EVENT RECORDINGS
  {
    name: "Love and Healing Events",
    slug: "love-and-healing-events",
    subdivision: SubdivisionType.LIVE_EVENTS,
    subtitle: "Practical self-healing and quick clearing processes.",
    description:
      "Galexis provides practical, applied metaphysics to your daily life so that you can release blocks, get back into your power, manifest better, and move into the Divine Flow. These events provide inspiration, energizing and healing.",
    imageUrl: "/images/Living Your Magical Life Videos-1.png",
    displayOrder: 4,
  },
  {
    name: "Ask Galexis",
    slug: "ask-galexis",
    subdivision: SubdivisionType.LIVE_EVENTS,
    subtitle: "Timeless and prescient perspectives on the world, politics, and the future.",
    description:
      "Galexis enjoys answering questions about the world, politics, where we are all headed, what is the future like, and other interesting topics. The perspectives they share are timeless and prescient.",
    imageUrl: "/images/ask-galexis.jpg",
    displayOrder: 5,
  },
  {
    name: "Private Sessions",
    slug: "private-sessions",
    subdivision: SubdivisionType.LIVE_EVENTS,
    subtitle: "Information you need to connect with Galexis One on One.",
    description:
      "Personalized, one-on-one trance channeling consultations with Galexis and individual spiritual healing appointments with Daniel Metraux.",
    imageUrl: "/images/channeling.png",
    displayOrder: 6,
  },
];

async function main() {
  console.log("\n🌱 Starting Database Seeding...\n");

  const superAdminEmail = process.env.SUPER_ADMIN_EMAIL || "superadmin@yopmail.com";
  const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD || "SuperAdmin@123456";

  const hashedSuperAdminPassword = await bcrypt.hash(superAdminPassword, 12);

  // 1. Seed Super Admin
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
  console.log(`✅ [1/3] Super Admin Ready: ${superAdmin.email}`);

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
  console.log(`✅ [2/3] System Admin Ready: ${admin.email}`);

  // 3. Seed 6 Galexis Categories
  console.log("\n📦 Seeding Galexis Shop Categories...");
  for (const cat of galexisCategories) {
    const category = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: {
        name: cat.name,
        subdivision: cat.subdivision,
        subtitle: cat.subtitle,
        description: cat.description,
        imageUrl: cat.imageUrl,
        displayOrder: cat.displayOrder,
      },
      create: {
        name: cat.name,
        slug: cat.slug,
        subdivision: cat.subdivision,
        subtitle: cat.subtitle,
        description: cat.description,
        imageUrl: cat.imageUrl,
        displayOrder: cat.displayOrder,
      },
    });
    console.log(`   ✔ Category Seeded: [${category.subdivision}] -> ${category.name}`);
  }
  console.log("✅ [3/3] All 6 Galexis Categories are Ready in Database!\n");
}

main()
  .catch((e) => {
    console.error("❌ Seeding failed with error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
