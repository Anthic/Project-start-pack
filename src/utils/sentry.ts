import * as Sentry from "@sentry/node";
import { nodeProfilingIntegration } from "@sentry/profiling-node";
import config from "../config";
import logger from "./logger";

export const initSentry = () => {
  if (!config.sentry.dsn) {
    logger.info("ℹ️ Sentry DSN not provided. Error tracking is disabled in this environment.");
    return;
  }

  Sentry.init({
    dsn: config.sentry.dsn,
    environment: config.env,
    integrations: [
      nodeProfilingIntegration(),
    ],
    // Tracing: 100% in development, 20% in production for optimal performance
    tracesSampleRate: config.env === "production" ? 0.2 : 1.0,
    // Profiles sample rate is relative to tracesSampleRate
    profilesSampleRate: config.env === "production" ? 0.2 : 1.0,
  });

  logger.info("🛡️ Sentry Error Tracking & APM initialized successfully.");
};

export { Sentry };