import { NextFunction, Request, Response } from "express";

import httpStatus from "http-status";
import { Secret } from "jsonwebtoken";
import config from "../../config";
import ApiError from "../../errors/ApiErrors";
import prisma from "../../shared/prisma";
import { jwtHelpers } from "../../utils/jwtHelpers";
import { forget, memo } from "../../utils/ttlCache";

// Looking the user up on every request costs a database round trip. A role or status
// change takes effect after at most this long.
const USER_CACHE_MS = process.env.NODE_ENV === "test" ? 0 : 30_000;

//  auth(UserRole.SUPER_ADMIN, UserRole.ADMIN)

const auth = (...roles: string[]) => {
  return async (
    req: Request & { user?: any },
    res: Response,
    next: NextFunction
  ) => {
    try {
      let token = req.headers.authorization;

      if (!token) {
        throw new ApiError(httpStatus.UNAUTHORIZED, "You are not authorized!");
      }

      // Strip 'Bearer ' prefix if present
      if (token.startsWith("Bearer ")) {
        token = token.slice(7).trim();
      }

      const verifiedUser = jwtHelpers.verifyToken(
        token,
        config.jwt.jwt_secret as Secret
      );

      const user = await memo(`auth:${verifiedUser.email}`, USER_CACHE_MS, () =>
        prisma.user.findUnique({
          where: {
            email: verifiedUser.email,
          },
          select: {
            id: true,
            email: true,
            role: true,
            status: true,
          },
        })
      );

      if (!user) {
        forget(`auth:${verifiedUser.email}`);
        throw new ApiError(httpStatus.NOT_FOUND, "This user is not found !");
      }

      if(user.status !== "ACTIVE"){
        throw new ApiError(httpStatus.FORBIDDEN , "Your account is not active!")
      }

      if(roles.length && !roles.includes(user.role)){
        throw new ApiError(httpStatus.FORBIDDEN , "Forbidden!")
      }

      req.user = verifiedUser;
      next();
    } catch (err) {
      next(err);
    }
  };
};

/**
 * Reads the login token when there is one, but never rejects: a visitor without a (valid) token
 * simply stays a guest. Used on checkout so a signed-in customer's order is linked to the account.
 */
export const optionalAuth = async (
  req: Request & { user?: any },
  _res: Response,
  next: NextFunction
) => {
  try {
    let token = req.headers.authorization;
    if (token) {
      if (token.startsWith("Bearer ")) token = token.slice(7).trim();
      const verifiedUser = jwtHelpers.verifyToken(
        token,
        config.jwt.jwt_secret as Secret
      );
      const user = await memo(`auth:${verifiedUser.email}`, USER_CACHE_MS, () =>
        prisma.user.findUnique({
          where: { email: verifiedUser.email },
          select: { id: true, email: true, role: true, status: true },
        })
      );
      if (user && user.status === "ACTIVE") req.user = verifiedUser;
    }
  } catch {
    // an expired or broken token is treated as a guest checkout
  }
  next();
};

export default auth;
