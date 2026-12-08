import { Server } from "http";
import app from "./app";
import config from "./config";
import logger from "./utils/logger";
import emailWorker from "./workers/emailWorker";
import maintenanceWorker from "./workers/maintenanceWorker";
import { scheduleMaintenanceJobs } from "./config/queue";
import redisClient from "./config/redis";
import prisma from "./shared/prisma";
import * as Sentry from "@sentry/node";

let server: Server;


// How long we wait for in-flight requests before forcing the exit (Docker waits 10s before SIGKILL).
const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;

/**
 * Stop accepting work, let in-flight requests finish, close every connection, then exit.
 * exitCode is 0 for a normal stop (SIGTERM/SIGINT) and 1 for a crash, so Docker, systemd and monitoring
 * can tell the difference.
 */
const gracefulShutdown = async (signal: string, exitCode = 0) => {
  if (shuttingDown) return; // a second signal must not start a second shutdown
  shuttingDown = true;
  logger.warn(`${signal} received. Starting graceful shutdown...`);

  // Safety net: never hang forever on a stuck connection.
  const force = setTimeout(() => {
    logger.error(`Graceful shutdown timed out after ${SHUTDOWN_TIMEOUT_MS}ms. Forcing exit.`);
    process.exit(exitCode || 1);
  }, SHUTDOWN_TIMEOUT_MS);
  force.unref();

  try {
    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => {
          logger.info("HTTP server closed successfully");
          resolve();
        });
        // Idle keep-alive sockets would otherwise keep close() waiting until the timeout.
        server.closeIdleConnections?.();
      });
    }

    await emailWorker.close();
    logger.info("Email worker closed successfully.");
    await maintenanceWorker.close();
    logger.info("Maintenance worker closed successfully.");

    await redisClient.quit();
    logger.info("Redis client closed successfully");
    await prisma.$disconnect();
    logger.info("Prisma client closed successfully");

    await Sentry.flush(2000).catch(() => undefined);

    logger.info("Graceful shutdown complete. Bye!");
    process.exit(exitCode);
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
      logger.info("Email worker started");
    });

    scheduleMaintenanceJobs()
      .then(() => logger.info("Maintenance jobs scheduled"))
      .catch((error) => logger.error("Could not schedule maintenance jobs:", error));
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


// A rejection nobody handled means the process is in an unknown state: finish what we can, then exit
// with code 1 so the orchestrator restarts us and monitoring records a crash (not a clean stop).
process.on("unhandledRejection", (err) => {
  logger.error("UnhandledRejection detected:", err);
  Sentry.captureException(err);
  void gracefulShutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (err) => {
  logger.error("UncaughtException detected:", err);
  Sentry.captureException(err);
  void gracefulShutdown("uncaughtException", 1);
});
