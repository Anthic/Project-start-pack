import { z } from "zod";

const loginValidationSchema = z.object({
  body: z.object({
    email: z
      .string({ required_error: "Email is required" })
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),
    password: z
      .string({ required_error: "Password is required" })
      .min(8, "Password must be at least 8 characters"),
  }),
});

const forgetPasswordValidationSchema = z.object({
  body: z.object({
    email: z
      .string({ required_error: "Email is required" })
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),
  }),
});

const verifyOTPValidationSchema = z.object({
  body: z.object({
    email: z
      .string({ required_error: "Email is required" })
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),
    otp: z
      .string({ required_error: "OTP is required" })
      .length(6, "OTP must be exactly 6 digits")
      .regex(/^\d+$/, "OTP must contain only digits"),
  }),
});

const resetPasswordValidationSchema = z.object({
  body: z.object({
    email: z
      .string({ required_error: "Email is required" })
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),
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

// Changing the sign-in email asks for the current password again, so a borrowed session cannot
// take the account over.
const changeEmailValidationSchema = z.object({
  body: z.object({
    currentPassword: z
      .string({ required_error: "Current password is required" })
      .min(1, "Current password is required"),
    newEmail: z
      .string({ required_error: "New email is required" })
      .trim()
      .toLowerCase()
      .max(254)
      .email("Please provide a valid email address"),
  }),
});

// Customer account created at checkout. The only rule on the password is its length.
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

const registerValidationSchema = z.object({
  body: z.object({
    firstName: z
      .string({ required_error: "First name is required" })
      .trim()
      .min(1, "First name is required")
      .max(60),
    lastName: z
      .string({ required_error: "Last name is required" })
      .trim()
      .min(1, "Last name is required")
      .max(60),
    email: z
      .string({ required_error: "Email is required" })
      .trim()
      .toLowerCase()
      .email("Please provide a valid email address"),
    password: z
      .string({ required_error: "Password is required" })
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password is too long"),
    phoneNumber: optionalText(40),
    country: optionalText(80),
    city: optionalText(80),
    state: optionalText(80),
    postalCode: optionalText(20),
    mailingListOptIn: z.boolean().optional().default(false),
  }),
});

// A blank box on the account page clears that detail (null); a missing key leaves it alone.
const clearableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === undefined ? undefined : v || null));

const updateProfileValidationSchema = z.object({
  body: z
    .object({
      firstName: z.string().trim().min(1, "First name is required").max(60).optional(),
      lastName: z.string().trim().min(1, "Last name is required").max(60).optional(),
      phoneNumber: clearableText(40),
      country: clearableText(80),
      city: clearableText(80),
      state: clearableText(80),
      postalCode: clearableText(20),
      mailingListOptIn: z.boolean().optional(),
    })
    // Anything else in the body (role, email, status...) is dropped, never saved.
    .strip(),
});

export const authValidation = {
  updateProfileValidationSchema,
  registerValidationSchema,
  loginValidationSchema,
  forgetPasswordValidationSchema,
  verifyOTPValidationSchema,
  resetPasswordValidationSchema,
  changePasswordValidationSchema,
  changeEmailValidationSchema,
};