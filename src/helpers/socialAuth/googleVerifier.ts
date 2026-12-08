import httpStatus from "http-status";
import { OAuth2Client } from "google-auth-library";
import config from "../../config";
import ApiError from "../../errors/ApiErrors";
import logger from "../../utils/logger";

const client = new OAuth2Client();

export type VerifiedIdentity = {
  /** Google's stable account id. Optional only so older callers/tests that omit it keep working. */
  sub?: string;
  email: string;
  name: string;
  picture?: string;
};

/**
 * Verifies a Google ID token on the server (signature, expiry, issuer, audience).
 * The identity returned here is the ONLY source of the user's email: never read it from the request body.
 */
export const verifyGoogleIdToken = async (idToken: string): Promise<VerifiedIdentity> => {
  const clientId = config.google.client_id;
  if (!clientId) {
    throw new ApiError(httpStatus.SERVICE_UNAVAILABLE, "Google sign-in is not configured.");
  }

  try {
    const ticket = await client.verifyIdToken({ idToken, audience: clientId });
    const payload = ticket.getPayload();

    if (!payload?.email || payload.email_verified !== true) {
      throw new ApiError(httpStatus.UNAUTHORIZED, "Google account email is not verified.");
    }

    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      name: payload.name || payload.email.split("@")[0],
      picture: payload.picture,
    };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Caller's fault (bad or expired token): log at warn with the reason, answer with a generic 401.
    logger.warn("Google ID token verification failed", { reason: (err as Error).message });
    throw new ApiError(httpStatus.UNAUTHORIZED, "Invalid Google token.");
  }
};
