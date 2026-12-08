import { z } from "zod";

/** The one canonical form of an email: no surrounding spaces, all lower case. */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/** Zod field for any email in a request: trims and lower-cases BEFORE validating. */
export const emailField = () =>
  z
    .string({ required_error: "Email is required" })
    .trim()
    .toLowerCase()
    .email("Please provide a valid email address");
