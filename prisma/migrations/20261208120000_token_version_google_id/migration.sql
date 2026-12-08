-- users.tokenVersion: lets the server invalidate every access token of a user immediately.
-- users.googleId: Google's stable account id, so a changed Google email cannot create a second account
-- or let one Google account be linked to two users.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "googleId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "users_googleId_key" ON "users"("googleId");
