import { NextFunction, Request, Response } from "express";

import httpStatus from "http-status";
import { Secret } from "jsonwebtoken";
import config from "../../config";
import ApiError from "../../errors/ApiErrors";
import redisClient from "../../config/redis";
import prisma from "../../shared/prisma";
import logger from "../../utils/logger";
import { jwtHelpers } from "../../utils/jwtHelpers";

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

      const user = await prisma.user.findUnique({
        where: {
          email: verifiedUser.email,
        },
        select : {
          id : true,
          email : true,
          role : true, 
          status : true,
          tokenVersion : true
        }
      });

      if (!user) {
        throw new ApiError(httpStatus.NOT_FOUND, "This user is not found !");
      }

      if(user.status !== "ACTIVE"){
        throw new ApiError(httpStatus.FORBIDDEN , "Your account is not active!")
      }

      // Password changed / account suspended / token theft detected since this token was issued.
      if ((verifiedUser.tv ?? 0) !== (user.tokenVersion ?? 0)) {
        throw new ApiError(httpStatus.UNAUTHORIZED, "Your session is no longer valid. Please log in again.");
      }

      // Logged out on this device: the refresh session is gone, so its access token must die too.
      if (verifiedUser.sid) {
        let revoked = false;
        try {
          revoked = (await redisClient.exists(`revoked:sid:${verifiedUser.sid}`)) === 1;
        } catch (err) {
          // Redis down: stay available rather than lock every user out. The token still expires on its own.
          logger.warn("Revoked-session check skipped (Redis unavailable)");
        }
        if (revoked) {
          throw new ApiError(httpStatus.UNAUTHORIZED, "You have been logged out. Please log in again.");
        }
      }

      if(roles.length && !roles.includes(user.role)){
        throw new ApiError(httpStatus.FORBIDDEN , "Forbidden!")
      }

      // Identity and role come from the database row we just loaded, not from the (possibly stale) token.
      req.user = { ...verifiedUser, id: user.id, email: user.email, role: user.role };
      next();
    } catch (err) {
      next(err);
    }
  };
};

export default auth;
