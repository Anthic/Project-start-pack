-- Customer accounts reuse the existing "users" table (role USER); this adds the billing details
-- a returning customer's checkout form is filled from.
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "country" TEXT,
  ADD COLUMN IF NOT EXISTS "city" TEXT,
  ADD COLUMN IF NOT EXISTS "state" TEXT,
  ADD COLUMN IF NOT EXISTS "postalCode" TEXT,
  ADD COLUMN IF NOT EXISTS "mailingListOptIn" BOOLEAN NOT NULL DEFAULT false;

-- Billing details typed on the checkout form.
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "firstName" TEXT,
  ADD COLUMN IF NOT EXISTS "lastName" TEXT,
  ADD COLUMN IF NOT EXISTS "phone" TEXT,
  ADD COLUMN IF NOT EXISTS "country" TEXT,
  ADD COLUMN IF NOT EXISTS "city" TEXT,
  ADD COLUMN IF NOT EXISTS "state" TEXT,
  ADD COLUMN IF NOT EXISTS "postalCode" TEXT,
  ADD COLUMN IF NOT EXISTS "comment" TEXT,
  ADD COLUMN IF NOT EXISTS "mailingListOptIn" BOOLEAN NOT NULL DEFAULT false;

-- Mailing list opt-ins from checkout.
CREATE TABLE IF NOT EXISTS "mailing_list_subscribers" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "firstName" TEXT,
  "lastName" TEXT,
  "source" TEXT NOT NULL DEFAULT 'checkout',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mailing_list_subscribers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "mailing_list_subscribers_email_key" ON "mailing_list_subscribers"("email");
