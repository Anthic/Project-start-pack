import { UserStatus } from "@prisma/client";
import { z } from "zod";
import { emailField } from "../../../utils/normalizeEmail";

const createUserValidationSchema = z.object({
  body: z.object({
    firstName: z
      .string({ required_error: "First name is required" })
      .min(1, "First name cannot be empty"),
    lastName: z.string().optional(),
    email: emailField(),
    password: z
      .string({ required_error: "Password is required" })
      .min(8, "Password must be at least 8 characters"),
    privacyPolicyAccepted: z
      .boolean({ required_error: "Privacy policy acceptance is required" })
      .refine((val) => val === true, {
        message: "You must accept the privacy policy to register",
      }),
  }),
});

const createSocialUserValidationSchema = z.object({
  body: z.object({
    provider: z.literal("google", {
      errorMap: () => ({ message: "Only the 'google' provider is supported" }),
    }),
    idToken: z
      .string({ required_error: "idToken is required" })
      .min(20, "idToken is invalid"),
  }),
});

/**
 * The profile fields a user may change. The controller parses the (possibly multipart) body and
 * validates it against this schema; unknown fields are dropped, so role/email/status can never slip in.
 */
const updateUserPayloadSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name cannot be empty").max(100).optional(),
    lastName: z.string().trim().max(100).optional(),
    phoneNumber: z
      .string()
      .trim()
      .regex(/^\+?[0-9\s\-()]{6,20}$/, "Phone number is invalid")
      .optional(),
    dateOfBirth: z.coerce
      .date({ invalid_type_error: "Date of birth is invalid" })
      .max(new Date(), "Date of birth cannot be in the future")
      .optional(),
    address: z.string().trim().max(300).optional(),
  })
  .strip();

const updateStatusValidationSchema = z.object({
  body: z.object({
    status: z.nativeEnum(UserStatus, {
      required_error: "User status is required",
    }),
  }),
});

export const UserValidation = {
  createUserValidationSchema,
  createSocialUserValidationSchema,
  updateUserPayloadSchema,
  updateStatusValidationSchema,
};
