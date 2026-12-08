import { z } from "zod";
import { emailField } from "../../../utils/normalizeEmail";

const loginValidationSchema = z.object({
  body: z.object({
    email: emailField(),
    password: z
      .string({ required_error: "Password is required" })
      .min(8, "Password must be at least 8 characters"),
  }),
});

const forgetPasswordValidationSchema = z.object({
  body: z.object({
    email: emailField(),
  }),
});

const verifyOTPValidationSchema = z.object({
  body: z.object({
    email: emailField(),
    otp: z
      .string({ required_error: "OTP is required" })
      .length(6, "OTP must be exactly 6 digits")
      .regex(/^\d+$/, "OTP must contain only digits"),
  }),
});

const resetPasswordValidationSchema = z.object({
  body: z.object({
    email: emailField(),
    otp: z
      .string({ required_error: "OTP is required" })
      .length(6, "OTP must be exactly 6 digits")
      .regex(/^\d+$/, "OTP must contain only digits"),
    password: z
      .string({ required_error: "New password is required" })
      .min(8, "Password must be at least 8 characters"),
  }),
});

const changePasswordValidationSchema = z.object({
  body: z.object({
    oldPassword: z
      .string({ required_error: "Old password is required" })
      .min(8, "Password must be at least 8 characters"),
    newPassword: z
      .string({ required_error: "New password is required" })
      .min(8, "Password must be at least 8 characters"),
  }),
});

export const authValidation = {
  loginValidationSchema,
  forgetPasswordValidationSchema,
  verifyOTPValidationSchema,
  resetPasswordValidationSchema,
  changePasswordValidationSchema,
};