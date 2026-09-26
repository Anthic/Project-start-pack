import { UserRole } from "@prisma/client";
import express from "express";
import auth from "../../middlewares/auth";
import { loginLimiter, otpLimiter } from "../../middlewares/rateLimiter";
import validateRequest from "../../middlewares/validateRequest";
import { AuthController } from "./auth.controller";
import { authValidation } from "./auth.validation";

import { UserController } from "../User/user.controller";
import { UserValidation } from "../User/user.validation";

const router = express.Router();

// 0. User Registration (Public)
router.post(
  "/register",
  validateRequest(UserValidation.createUserValidationSchema),
  UserController.createUser
);

// 1. User Login (Rate limited)
router.post(
  "/login",
  loginLimiter,
  validateRequest(authValidation.loginValidationSchema),
  AuthController.loginUser
);

// 2. Verify Account OTP
router.post(
  "/verify-otp",
  otpLimiter,
  validateRequest(authValidation.verifyOTPValidationSchema),
  AuthController.verifyUserByOTP
);

// 3. Request Password Reset OTP
router.post(
  "/forgot-password",
  otpLimiter,
  validateRequest(authValidation.forgetPasswordValidationSchema),
  AuthController.forgetPassword
);

// 4. Complete Password Reset (Public with OTP Gate)
router.post(
  "/reset-password",
  otpLimiter,
  validateRequest(authValidation.resetPasswordValidationSchema),
  AuthController.resetPassword
);

// 5. Change Password (Authenticated User)
router.post(
  "/change-password",
  auth(UserRole.ADMIN, UserRole.USER),
  validateRequest(authValidation.changePasswordValidationSchema),
  AuthController.changePassword
);

// 6. Refresh Token (Rotates both Access & Refresh Tokens)
router.post("/refresh-token", AuthController.refreshToken);

// 7. Get Logged In User Profile
router.get(
  "/me",
  auth(UserRole.ADMIN, UserRole.USER),
  AuthController.getMyProfile
);

// 8. Logout
router.post(
  "/logout",
  auth(UserRole.ADMIN, UserRole.USER),
  AuthController.logOutUser
);

export const AuthRoutes = router;