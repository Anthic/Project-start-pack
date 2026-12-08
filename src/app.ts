import bodyParser from "body-parser";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { Application, NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import path from "path";
import GlobalErrorHandler from "./app/middlewares/globalErrorHandler";
import router from "./app/routes";
import logger from "./utils/logger";
import helmet from "helmet";
import redisClient from "./config/redis";
import prisma from "./shared/prisma";
import swaggerUi from "swagger-ui-express";
import { swaggerDocs } from "./config/swagger";
import { requestIdMiddleware } from "./app/middlewares/requestId";
import { initSentry } from "./utils/sentry";
import { adminPanelLimiter, apiLimiter } from "./app/middlewares/rateLimiter";
import { basicAuth } from "./app/middlewares/basicAuth";
import { serveUploads } from "./app/middlewares/serveUploads";
import config from "./config";
import ApiError from "./errors/ApiErrors";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { emailQueue } from "./config/queue";
const app: Application = express();

// Number of reverse proxies between the internet and Node (Caddy/nginx on the same host = 1,
// Cloudflare -> nginx -> app = 2). Never `true`: that would trust a client-supplied X-Forwarded-For.
// Must be set before any middleware that reads req.ip (rate limiters, logging).
app.set("trust proxy", config.trust_proxy_hops);

// Initialize Sentry error tracking early
initSentry();

const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(",")
  : ["http://localhost:3000", "http://localhost:3001"];


export const corsOptions = {
  origin: (
    origin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void
  ) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new ApiError(httpStatus.FORBIDDEN, "Origin not allowed by CORS"));
    }
  },
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
};

// Middleware setup
app.use(helmet());
app.use(cors(corsOptions));
app.use(cookieParser());
app.use(express.json());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static("public"));

// Route handler for the root endpoint
app.get("/", (req: Request, res: Response) => {
  res.send({
    message: "Welcome to the API",
  });
});

// app.use("/uploads", express.static(path.join("/var/www/uploads")));
app.use("/uploads", serveUploads);

// Correlation ID middleware
app.use(requestIdMiddleware);

// Log incoming requests
app.use((req: Request, res: Response, next: NextFunction) => {
  logger.info(`Incoming request: ${req.method} ${req.originalUrl}`, {
    requestId: req.requestId,
  });
  next();
});

// Apply rate limiting to all API endpoints
app.use("/api", apiLimiter);

// Bull Board queue dashboard: OFF unless ENABLE_BULL_BOARD=true, and always behind Basic auth.
// Failed attempts are rate limited (5 per 15 minutes per IP) by adminPanelLimiter.
if (config.bull_board.enabled) {
  const bullBoardAdapter = new ExpressAdapter();
  bullBoardAdapter.setBasePath("/admin/queues");
  createBullBoard({
    queues: [new BullMQAdapter(emailQueue)],
    serverAdapter: bullBoardAdapter,
  });
  app.use(
    "/admin/queues",
    adminPanelLimiter,
    basicAuth(config.bull_board.user as string, config.bull_board.password as string),
    bullBoardAdapter.getRouter()
  );
}

// Setup API routes
app.use("/api/v1", router);
// API docs map every endpoint for an attacker: only expose them outside production
// (set ENABLE_API_DOCS=true to publish them on purpose).
if (config.env !== "production" || process.env.ENABLE_API_DOCS === "true") {
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocs));
}
// health check
app.get("/health", async (req, res) => {
  try {
    const dbCheck = await prisma.$queryRaw`SELECT 1`
      .then(() => "healthy")
      .catch(() => "unhealthy");

    const redisCheck = await redisClient.ping()
      .then((pong) => (pong === "PONG" ? "healthy" : "unhealthy"))
      .catch(() => "unhealthy");

    const isHealthy = dbCheck === "healthy" && redisCheck === "healthy";

    res.status(isHealthy ? 200 : 503).json({
      success: isHealthy,
      message: isHealthy ? "System is fully operational" : "System is degraded",
      timestamp: new Date().toISOString(),
      uptime: `${Math.floor(process.uptime())}s`,
      services: {
        database: dbCheck,
        redis: redisCheck,
      },
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      message: "Health check failed",
    });
  }
});

// Error handling middleware
app.use(GlobalErrorHandler);

// 404 Not Found handler
app.use((req: Request, res: Response) => {
  res.status(httpStatus.NOT_FOUND).json({
    success: false,
    message: "Route not found",
    error: { path: req.originalUrl },
  });
});
export default app;
