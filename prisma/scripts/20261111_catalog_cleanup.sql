-- One-time data cleanup for the live database. Run it ONCE, after migration
-- 20261111000100 is applied and after a database backup:
--   npx prisma db execute --file prisma/scripts/20261111_catalog_cleanup.sql --schema prisma/schema.prisma
--
-- Safe to run again: both statements only touch rows that still need the change.
-- Past orders are not affected: order_items keeps its own copy of title, number and price,
-- and its link to a deleted catalog item is set to NULL by the foreign key.

BEGIN;

-- 1. Remove the 30 placeholder items that only existed as aliases for hardcoded
--    frontend IDs. None of them is in the client's item list; most point at the
--    delivery link of a different item.
DELETE FROM "catalog_items"
WHERE "slug" IN (
  '501', '502',
  'ask-galexis-414', 'ask-galexis-416', 'ask-galexis-418', 'ask-galexis-420',
  'expanding-beyond-your-box', 'healing-the-destructive-ego', 'mind-talk-mindfulness-new-story',
  'love-healing-185', 'love-healing-218', 'love-healing-243', 'love-healing-294',
  'magical-money-409', 'magical-money-410', 'magical-money-411', 'magical-money-412', 'magical-money-414',
  'part-one', 'part-two', 'part-three', 'part-four', 'part-five',
  'workshop-118', 'workshop-118-1', 'workshop-118-2', 'workshop-118-3',
  'workshop-118-4', 'workshop-118-5', 'workshop-118-6'
);

-- 2. Move the item number out of the title into its own column:
--    "401 Bringing Your Fabulous Future Here and Now" -> itemNumber "401", title "Bringing Your ...".
UPDATE "catalog_items"
SET "itemNumber" = substring("title" from '^(\d{2,4})\s'),
    "title"      = regexp_replace("title", '^\d{2,4}\s+', '')
WHERE "itemNumber" IS NULL
  AND "title" ~ '^\d{2,4}\s';

COMMIT;

-- Result check: expect 108 items, 107 with a number (the free gift has none).
SELECT count(*) AS items, count("itemNumber") AS with_number FROM "catalog_items";
