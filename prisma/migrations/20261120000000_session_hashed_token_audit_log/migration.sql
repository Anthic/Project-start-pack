-- Brings the database in line with schema.prisma.
-- Written to be safe on BOTH a fresh database (init migration just ran) and a database that was
-- previously created with `prisma db push` (columns/tables may already exist).

-- 1) sessions.refreshToken (plaintext) -> sessions.hashedToken (SHA-256 hex, same as hashToken() in src/utils/tokenHelpers.ts)
--    Existing sessions are converted, not deleted, so nobody is logged out by this deploy.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'sessions' AND column_name = 'hashedToken'
  ) THEN
    ALTER TABLE "sessions" ADD COLUMN "hashedToken" TEXT;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'sessions' AND column_name = 'refreshToken'
  ) THEN
    -- sha256(bytea) is built into PostgreSQL 11+, no extension needed
    UPDATE "sessions"
       SET "hashedToken" = encode(sha256(convert_to("refreshToken", 'UTF8')), 'hex')
     WHERE "hashedToken" IS NULL;
    ALTER TABLE "sessions" DROP COLUMN "refreshToken";
  END IF;
END $$;

ALTER TABLE "sessions" ALTER COLUMN "hashedToken" SET NOT NULL;

DROP INDEX IF EXISTS "sessions_refreshToken_key";
CREATE UNIQUE INDEX IF NOT EXISTS "sessions_hashedToken_key" ON "sessions"("hashedToken");

-- 2) audit_logs
CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "details" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_userId_fkey') THEN
    ALTER TABLE "audit_logs"
      ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId")
      REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 3) The demo "tests" table belonged to the removed /api/v1/test routes
DROP TABLE IF EXISTS "tests";
