import * as crypto from "crypto";
import { Secret } from "jsonwebtoken";
import config from "../config";
import { jwtHelpers } from "./jwtHelpers";

export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type TokenUser = { id: string; email: string; role: string; tokenVersion?: number };

/** "15m" / "1h" / "30s" / "7d" / plain seconds -> seconds. Falls back to 15 minutes. */
export const durationToSeconds = (value: string): number => {
  const m = /^(\d+)\s*([smhd])?$/i.exec(value.trim());
  if (!m) return 15 * 60;
  const n = Number(m[1]);
  const unit = (m[2] ?? "s").toLowerCase();
  return n * ({ s: 1, m: 60, h: 3600, d: 86400 }[unit] as number);
};

/** How long an access token can live. A revoked session must stay denied at least this long. */
export const accessTokenTtlSeconds = () => durationToSeconds(String(config.jwt.expires_in));

/**
 * Issues an access + refresh token pair.
 *  - `tv`  = the user's tokenVersion. If it no longer matches the database, the token is dead.
 *  - `sid` = the session this pair belongs to, so logging out can kill this device's access token.
 *  - the refresh token carries a random `jti` so two tokens issued in the same second are never
 *    identical (the sessions table has a unique constraint on the token hash).
 */
export const issueTokenPair = (user: TokenUser, sessionId?: string) => {
  const payload = {
    id: user.id,
    email: user.email,
    role: user.role,
    tv: user.tokenVersion ?? 0,
    ...(sessionId ? { sid: sessionId } : {}),
  };

  const accessToken = jwtHelpers.generateToken(
    payload,
    config.jwt.jwt_secret as Secret,
    config.jwt.expires_in as string
  );

  const refreshToken = jwtHelpers.generateToken(
    { ...payload, jti: crypto.randomUUID() },
    config.jwt.refresh_token_secret as Secret,
    config.jwt.refresh_token_expires_in as string
  );

  return { accessToken, refreshToken };
};
