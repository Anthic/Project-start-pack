import { Server } from "http";
import app from "./app";
import config from "./config";
import logger from "./utils/logger";
import emailWorker from "./workers/emailWorker";
import redisClient from "./config/redis";
import prisma from "./shared/prisma";
import { OutboxService } from "./app/modules/Outbox/outbox.service";
import { OrderReconcile } from "./app/modules/Order/order.reconcile";
import { startKeepWarm, stopKeepWarm } from "./utils/keepWarm";
import { AlertService } from "./app/modules/Alert/alert.service";

let server: Server;


//shutdown function
const gracefulShutdown = async (signal: string) => {
  logger.warn(`${signal} received. Starting graceful shutdown...`);
  try {
    // 1. Stop background pollers and cron jobs first
    OutboxService.stopOutboxWorker();
    logger.info("Outbox worker stopped successfully.");
    OrderReconcile.stopReconcileJob(); // <-- Reconcile job stopped
    AlertService.stopAlertJob();
    stopKeepWarm();
    logger.info("Order reconcile job stopped successfully.");

    // 2. Stop BullMQ worker
    await emailWorker.close();
    logger.info("Email worker closed successfully.");

    // 3. Close HTTP server
    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => {
          logger.info("HTTP server closed successfully");
          resolve();
        });
      });
    }

    // 4. Safely close database and redis connections last
    await redisClient.quit();
    logger.info("Redis client closed successfully");

    await prisma.$disconnect();
    logger.info("Prisma client closed successfully");

    logger.info("Graceful shutdown complete. Bye!");
    process.exit(0);
  } catch (error) {
    logger.error("Error during graceful shutdown:", error);
    process.exit(1);
  }
};


// Main function to start the server
function main() {
  try {
    server = app.listen(config.port, () => {
      logger.info(`Server is running on port ${config.port}`);
      OutboxService.startOutboxWorker();
      OrderReconcile.startReconcileJob(); // <-- Step 5 reconcile job
      AlertService.startAlertJob();
      startKeepWarm();
    });
  } catch (error) {
    logger.error("Failed to start server:", error);
    process.exit(1);
  }
}

main();


//for docker kubernates 
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
//ctrl + c come for terminal
process.on("SIGINT", () => gracefulShutdown("SIGINT"));


process.on("unhandledRejection", (err) => {
  logger.error("UnhandledRejection detected:", err);
  gracefulShutdown("unhandledRejection");
});

process.on("uncaughtException", (err) => {
  logger.error("UncaughtException detected:", err);
  process.exit(1);
});
