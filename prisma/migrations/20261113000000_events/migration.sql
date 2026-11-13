-- Events for the public /events page, managed from the admin dashboard.
--
-- Safe to run on the live database: it only creates a new table and an index.
-- Old application code keeps working (it never reads this table).
--
-- Rollback (run manually if this deploy has to be undone):
--   DROP TABLE "events";

-- CreateTable
CREATE TABLE "events" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "excerpt" TEXT,
    "description" TEXT,
    "zoomLink" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "events_slug_key" ON "events"("slug");

-- CreateIndex
CREATE INDEX "events_isPublished_startsAt_idx" ON "events"("isPublished", "startsAt");

-- An event cannot end before it starts. Prisma ignores CHECK constraints when diffing,
-- so this lives here and in the request validation.
ALTER TABLE "events" ADD CONSTRAINT "events_ends_after_starts" CHECK ("endsAt" > "startsAt");
