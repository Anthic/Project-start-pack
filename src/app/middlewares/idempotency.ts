import { NextFunction, Request, Response } from "express";
import crypto from "crypto";
import httpStatus from "http-status";
import { IdempotencyKey, Prisma } from "@prisma/client";
import prisma from "../../shared/prisma";
import ApiError from "../../errors/ApiErrors";

const TTL_MS = 24 * 60 * 60 * 1000;
const STALE_MS = 60 * 1000;

const toJsonInput = (
  value: unknown
): Prisma.InputJsonValue | typeof Prisma.JsonNull =>
  value === null || value === undefined
    ? Prisma.JsonNull
    : (value as Prisma.InputJsonValue);

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

const PROCESSING_MESSAGE =
  "A request with this idempotency key is currently being processed";

export const idempotencyMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (!["POST", "PUT", "PATCH"].includes(req.method)) return next();

  const rawKey = req.headers["idempotency-key"];
  if (typeof rawKey !== "string" || !rawKey) return next();

  const owner =
    (req as Request & { user?: { id?: string } }).user?.id ?? req.ip;
  const key = `${owner}:${rawKey}`;

  const requestHash = crypto
    .createHash("sha256")
    .update(JSON.stringify(req.body ?? {}))
    .digest("hex");

  const createRecord = () =>
    prisma.idempotencyKey.create({
      data: {
        key,
        requestPath: req.originalUrl,
        requestHash,
        expiresAt: new Date(Date.now() + TTL_MS),
      },
    });

  try {
    let existing: IdempotencyKey | null = null;

    try {
      await createRecord();
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      existing = await prisma.idempotencyKey.findUnique({ where: { key } });
    }

    if (existing) {
      const now = Date.now();
      const expired = existing.expiresAt.getTime() < now;
      const stale =
        existing.statusCode === null &&
        now - existing.createdAt.getTime() > STALE_MS;

      if (expired || stale) {
        await prisma.idempotencyKey.deleteMany({ where: { key } });
        try {
          await createRecord();
        } catch (e) {
          if (isUniqueViolation(e)) {
            throw new ApiError(httpStatus.CONFLICT, PROCESSING_MESSAGE);
          }
          throw e;
        }
      } else {
        if (existing.requestHash !== requestHash) {
          throw new ApiError(
            httpStatus.UNPROCESSABLE_ENTITY,
            "Idempotency key reuse with different request payload"
          );
        }
        if (existing.statusCode !== null) {
          return res.status(existing.statusCode).json(existing.responseBody);
        }
        throw new ApiError(httpStatus.CONFLICT, PROCESSING_MESSAGE);
      }
    }

    const originalJson = res.json.bind(res);
    res.json = ((body?: unknown) => {
      const status = res.statusCode;

      const op =
        status >= 200 && status < 300
          ? prisma.idempotencyKey.update({
              where: { key },
              data: { responseBody: toJsonInput(body), statusCode: status },
            })
          : prisma.idempotencyKey.deleteMany({ where: { key } });

      op.catch((err) => console.error("Idempotency save failed:", err));

      return originalJson(body);
    }) as typeof res.json;

    next();
  } catch (error) {
    next(error);
  }
};