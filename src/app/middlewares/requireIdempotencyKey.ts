import { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import ApiError from "../../errors/ApiErrors";

export const requireIdempotencyKey = (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  const key = req.headers["idempotency-key"];

  if (typeof key !== "string" || key.length < 16 || key.length > 128) {
    return next(
      new ApiError(
        httpStatus.BAD_REQUEST,
        "A valid Idempotency-Key header (16-128 chars) is required"
      )
    );
  }

  next();
};