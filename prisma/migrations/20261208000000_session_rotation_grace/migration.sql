-- Refresh-token rotation grace window + indexes used by "delete all sessions of a user" and expiry cleanup.
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "prevHashedToken" TEXT;
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "rotatedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "sessions_prevHashedToken_key" ON "sessions"("prevHashedToken");
CREATE INDEX IF NOT EXISTS "sessions_userId_idx" ON "sessions"("userId");
CREATE INDEX IF NOT EXISTS "sessions_expiresAt_idx" ON "sessions"("expiresAt");
