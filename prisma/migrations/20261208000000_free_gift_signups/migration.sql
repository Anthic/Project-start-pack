CREATE TABLE IF NOT EXISTS "free_gift_signups" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  "sentByEmail" TEXT,
  "sendingAt" TIMESTAMP(3),
  "sendAttempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  CONSTRAINT "free_gift_signups_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "free_gift_signups_email_key" ON "free_gift_signups"("email");
CREATE INDEX IF NOT EXISTS "free_gift_signups_sentAt_createdAt_idx" ON "free_gift_signups"("sentAt", "createdAt");
