import { Job, Worker } from "bullmq";
import redisClient from "../config/redis";
import prisma from "../shared/prisma";
import logger from "../utils/logger";

/** Deletes sessions whose refresh token has already expired. They can never be used again. */
export const purgeExpiredSessions = async (): Promise<number> => {
  const { count } = await prisma.session.deleteMany({
    where: { expiresAt: { lt: new Date() } },
  });
  return count;
};

const maintenanceWorker = new Worker(
  "maintenance-queue",
  async (job: Job) => {
    if (job.name === "purge-expired-sessions") {
      const removed = await purgeExpiredSessions();
      logger.info(`Maintenance [${job.id}]: removed ${removed} expired session(s)`);
      return { removed };
    }
    logger.warn(`Maintenance: unknown job "${job.name}" ignored`);
  },
  { connection: redisClient, concurrency: 1 }
);

maintenanceWorker.on("failed", (job, err) => {
  logger.error(`Maintenance job [${job?.id}] failed:`, err.message);
});

export default maintenanceWorker;
