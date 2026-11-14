import { NextFunction, Request, Response } from "express";
import logger from "../../utils/logger";
import { recordLatency } from "../../utils/latency";

const SLOW_MS = 800;

/** Times every API request, adds a Server-Timing header, and logs the slow ones. */
export const latencyMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const start = process.hrtime.bigint();

  // The header has to be set before the response is sent.
  const originalWriteHead = res.writeHead.bind(res);
  res.writeHead = ((...args: Parameters<typeof res.writeHead>) => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    if (!res.headersSent) res.setHeader("Server-Timing", `app;dur=${ms.toFixed(1)}`);
    return originalWriteHead(...args);
  }) as typeof res.writeHead;

  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    // The route pattern (/admin/:id) keeps ids out of the key.
    const pattern = req.route?.path ? `${req.baseUrl}${req.route.path}` : req.baseUrl || req.path;
    recordLatency(`${req.method} ${pattern}`, ms);
    if (ms > SLOW_MS) logger.warn(`Slow request: ${req.method} ${pattern} took ${Math.round(ms)}ms status=${res.statusCode}`);
  });

  next();
};
