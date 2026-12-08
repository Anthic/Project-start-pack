import { PrismaClient } from "@prisma/client";
import { initiateSuperAdmin } from "../app/db/db";
import logger from "../utils/logger";

const prisma = new PrismaClient();

// Handle connection issues
async function connectPrisma() {
  try {
    await prisma.$connect();
    console.log("Prisma connected to the database successfully!");

    // initiate super admin (never let a failure here become an unhandled rejection)
    initiateSuperAdmin().catch((error) => {
      logger.error("Super admin bootstrap failed:", error);
    });
  } catch (error) {
    console.error("Prisma connection failed:", error);
    process.exit(1); // Exit process with failure
  }

  // Shutdown is owned by server.ts (gracefulShutdown). A second SIGINT handler here would race it.
}

connectPrisma();

export default prisma;
