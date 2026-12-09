import { UserRole } from "@prisma/client";
import express from "express";
import auth from "../../middlewares/auth";
import { loginLimiter, otpLimiter, registerLimiter } from "../../middlewares/rateLimiter";
import validateRequest from "../../middlewares/validateRequest";
import { AuthController } from "./auth.controller";
import { authValidation } from "./auth.validation";

const router = express.Router();

// 1. User Login (Rate limited)
router.post(
  "/login",
  loginLimiter,
  validateRequest(authValidation.loginValidationSchema),
  AuthController.loginUser
);

// 1b. Customer sign-up at checkout (Rate limited). Always creates a plain USER account.
router.post(
  "/register",
  registerLimiter,
  validateRequest(authValidation.registerValidationSchema),
  AuthController.registerCustomer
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
  loginLimiter,
  auth(UserRole.ADMIN, UserRole.USER),
  validateRequest(authValidation.changePasswordValidationSchema),
  AuthController.changePassword
);

// 5b. Change sign-in email (Admin only, asks for the current password, rate limited)
router.post(
  "/change-email",
  loginLimiter,
  auth(UserRole.ADMIN),
  validateRequest(authValidation.changeEmailValidationSchema),
  AuthController.changeEmail
);

// 6. Refresh Token (Rotates both Access & Refresh Tokens)
router.post("/refresh-token", AuthController.refreshToken);

// 7. Get Logged In User Profile
router.get(
  "/me",
  auth(UserRole.ADMIN, UserRole.USER),
  AuthController.getMyProfile
);

// 7b. Update my own details (allowlisted fields only)
router.patch(
  "/me",
  auth(UserRole.ADMIN, UserRole.USER),
  validateRequest(authValidation.updateProfileValidationSchema),
  AuthController.updateMyProfile
);

// 8. Logout. Deliberately without the access-token check: it is identified by the refresh cookie,
// so it still works after the 15-minute access token has expired.
router.post("/logout", AuthController.logOutUser);

export const AuthRoutes = router;