-- Admin dashboard v2: link tracker, order timeline, customer notes, alerts.

-- Customers are identified by a lower-cased email address.
UPDATE "orders" SET "customerEmail" = lower("customerEmail") WHERE "customerEmail" <> lower("customerEmail");

-- Orders: tracker columns and the index the queue and the report filter on.
ALTER TABLE "orders"
  ADD COLUMN "fulfilledAt" TIMESTAMP(3),
  ADD COLUMN "fulfilledById" TEXT,
  ADD COLUMN "fulfillmentNote" TEXT;

CREATE INDEX "orders_status_paidAt_idx" ON "orders"("status", "paidAt");

-- Orders that were already marked as sent get a date, so reports have one.
UPDATE "orders" SET "fulfilledAt" = "updatedAt" WHERE "status" = 'FULFILLED' AND "fulfilledAt" IS NULL;

-- Enums
CREATE TYPE "OrderEventType" AS ENUM ('PAID', 'LINKS_SENT', 'LINKS_UNSENT', 'REFUNDED', 'NOTE_ADDED', 'EMAIL_SENT', 'EMAIL_FAILED');
CREATE TYPE "AlertType" AS ENUM ('LINK_OVERDUE', 'ORDER_STUCK_PENDING', 'EMAIL_FAILED', 'PAYMENT_MISMATCH', 'DISPUTE_OR_REFUND', 'WEBHOOK_FAILING', 'NO_SALES');
CREATE TYPE "AlertSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- order_events
CREATE TABLE "order_events" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "type" "OrderEventType" NOT NULL,
    "actorId" TEXT,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "order_events_orderId_createdAt_idx" ON "order_events"("orderId", "createdAt");
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Paid orders that exist today get their PAID event, so the timeline is complete.
INSERT INTO "order_events" ("id", "orderId", "type", "createdAt")
SELECT 'ev_paid_' || "id", "id", 'PAID', COALESCE("paidAt", "createdAt")
FROM "orders" WHERE "status" IN ('PAID', 'FULFILLED', 'REFUNDED', 'DISPUTED', 'REVIEW') AND "paidAt" IS NOT NULL;

-- customer_notes
CREATE TABLE "customer_notes" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_notes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "customer_notes_email_key" ON "customer_notes"("email");

-- alerts
CREATE TABLE "alerts" (
    "id" TEXT NOT NULL,
    "type" "AlertType" NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "orderId" TEXT,
    "message" TEXT NOT NULL,
    "meta" JSONB,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "acknowledgedById" TEXT,
    "notifiedAt" TIMESTAMP(3),

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "alerts_dedupeKey_key" ON "alerts"("dedupeKey");
CREATE INDEX "alerts_status_severity_idx" ON "alerts"("status", "severity");

-- alert_settings
CREATE TABLE "alert_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "linkOverdueHours" INTEGER NOT NULL DEFAULT 12,
    "pendingStuckMinutes" INTEGER NOT NULL DEFAULT 30,
    "noSalesDays" INTEGER NOT NULL DEFAULT 0,
    "notifyEmail" TEXT,

    CONSTRAINT "alert_settings_pkey" PRIMARY KEY ("id")
);
INSERT INTO "alert_settings" ("id") VALUES ('default');
