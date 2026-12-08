import { Worker, Job } from "bullmq";
import { EmailJobData } from "../config/queue";
import redisClient from "../config/redis";
import { discardOtpSendCopy, OtpPurpose, peekOtpForSending } from "../utils/otpStore";
import { otpEmail } from "../emails/otpEmail";
import emailSender from "../helpers/emailSender/emailSender";
import { accountExistsEmail } from "../emails/accountExistsEmail";
import config from "../config";
import logger from "../utils/logger";

const SUBJECTS: Record<EmailJobData["template"], string> = {
  "verify-otp": "Verify Your Account",
  "reset-otp": "Password Reset OTP",
  "account-exists": "You already have an account",
};

const PURPOSES: Partial<Record<EmailJobData["template"], OtpPurpose>> = {
  "verify-otp": "verify",
  "reset-otp": "reset",
};

export type { EmailJobData };

const emailWorker = new Worker<EmailJobData>(
  "email-queue",
  async (job: Job<EmailJobData>) => {
    const { template, to } = job.data;

    // The OTP lives only in Redis (5 minute TTL). If it expired while the job waited
    // or was retried, do not send a dead code: finish the job quietly.
    // No code involved: just tell the owner they already have an account.
    if (template === "account-exists") {
      await emailSender(SUBJECTS[template], to, accountExistsEmail(config.url.frontend_url));
      logger.info(`Email sent successfully [${job.id}]`, { template });
      return;
    }

    const purpose = PURPOSES[template] as OtpPurpose;
    const otp = await peekOtpForSending(to, purpose);
    if (!otp) {
      logger.warn(`Email job [${job.id}] skipped: OTP expired or missing`, { template });
      return;
    }

    logger.info(`Processing email job [${job.id}]`, { template });
    await emailSender(SUBJECTS[template], to, otpEmail(otp));
    await discardOtpSendCopy(to, purpose); // plaintext code no longer exists anywhere after this
    logger.info(`Email sent successfully [${job.id}]`, { template });
  },
  {
    connection: redisClient,
    concurrency: 5,
  }
);

emailWorker.on("completed", (job) => {
  logger.info(`Email job [${job.id}] completed.`);
});
emailWorker.on("failed", (job, err) => {
  logger.error(`Email job [${job?.id}] failed:`, err.message);
});

export default emailWorker;
