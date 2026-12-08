import { Queue } from "bullmq";
import redisClient from "./redis";

// Job data NEVER contains secrets. For OTP emails it is only { template, to };
// ("account-exists" carries no code at all);
// the worker reads the short-lived OTP from Redis at send time.
export type EmailJobData = {
  template: "verify-otp" | "reset-otp" | "account-exists";
  to: string;
};

export const emailQueue = new Queue<EmailJobData>("email-queue", {
  connection: redisClient,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 2000,
    },
    // Keep a little history for debugging, bounded so Redis does not grow forever.
    removeOnComplete: { age: 3600, count: 1000 },
    removeOnFail: { age: 24 * 3600, count: 1000 },
  },
});

// Housekeeping jobs (expired sessions, ...). Kept apart from email so a slow cleanup never delays an OTP mail.
export const maintenanceQueue = new Queue("maintenance-queue", {
  connection: redisClient,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { age: 24 * 3600, count: 100 },
    removeOnFail: { age: 7 * 24 * 3600, count: 100 },
  },
});

/** Idempotent: safe to call on every boot and from several instances (BullMQ de-duplicates by scheduler id). */
export const scheduleMaintenanceJobs = async () => {
  await maintenanceQueue.upsertJobScheduler(
    "purge-expired-sessions",
    { pattern: "0 3 * * *" }, // every day at 03:00 server time
    { name: "purge-expired-sessions" }
  );
};
