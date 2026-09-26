import { UserStatus } from "@prisma/client";
import { z } from "zod";

const createUserValidationSchema = z.object({
  body: z.object({
    firstName: z
      .string({ required_error: "First name is required" })
      .min(1, "First name cannot be empty"),
    lastName: z.string().optional(),
    email: z
      .string({ required_error: "Email is required" })
      .email("Please provide a valid email address"),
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
    name: z
      .string({ required_error: "Name is required" })
      .min(1, "Name cannot be empty"),
    email: z
      .string({ required_error: "Email is required" })
      .email("Please provide a valid email address"),
    image: z.string().optional(),
    provider: z
      .string({ required_error: "OAuth provider is required" })
      .min(1, "Provider cannot be empty"),
  }),
});

const updateUserValidationSchema = z.object({
  body: z.object({
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    phoneNumber: z.string().optional(),
    dateOfBirth: z.string().optional(),
    address: z.string().optional(),
    data: z.string().optional(), // For multipart/form-data where json is stringified in 'data'
  }),
});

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
  updateUserValidationSchema,
  updateStatusValidationSchema,
};
