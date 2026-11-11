-- Catalog item fields the client asked for (item number, length, sale price)
-- and order numbers that start at 10,001.
--
-- Safe to run on the live database: only adds nullable columns / a column with a
-- constant default on a table of a few hundred rows, so no rewrite and no long lock.
-- Old application code keeps working (it simply ignores the new columns).
--
-- Rollback (run manually if this deploy has to be undone):
--   ALTER TABLE "catalog_items" DROP CONSTRAINT "catalog_items_sale_price_valid";
--   ALTER TABLE "catalog_items" DROP CONSTRAINT "catalog_items_sale_price_non_negative";
--   ALTER TABLE "catalog_items" DROP CONSTRAINT "catalog_items_price_non_negative";
--   DROP INDEX "catalog_items_itemNumber_key";
--   ALTER TABLE "catalog_items" DROP COLUMN "itemNumber", DROP COLUMN "isOnSale",
--     DROP COLUMN "salePrice", DROP COLUMN "length";
--   ALTER INDEX "orders_orderNumber_key" RENAME TO "orders_ordernumber_unique";  -- live database only
--   (the order number sequence does not need to be rolled back)

-- AlterTable
ALTER TABLE "catalog_items" ADD COLUMN     "itemNumber" TEXT,
ADD COLUMN     "isOnSale" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "salePrice" DOUBLE PRECISION,
ADD COLUMN     "length" TEXT;

-- CreateIndex
-- Two items can never share an item number: the client finds the delivery link by this number.
CREATE UNIQUE INDEX "catalog_items_itemNumber_key" ON "catalog_items"("itemNumber");

-- Invariants Prisma cannot express in schema.prisma (it ignores CHECK constraints when diffing).
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_price_non_negative"
  CHECK ("price" IS NULL OR "price" >= 0);

ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_sale_price_non_negative"
  CHECK ("salePrice" IS NULL OR "salePrice" >= 0);

-- An item on sale must have a sale price that is lower than its regular price.
ALTER TABLE "catalog_items" ADD CONSTRAINT "catalog_items_sale_price_valid"
  CHECK ("isOnSale" = false OR ("price" IS NOT NULL AND "salePrice" IS NOT NULL AND "salePrice" < "price"));

-- The live database got its orderNumber unique index from hand-written SQL under a
-- different name. Rename it to the name Prisma expects (no-op on a fresh database).
ALTER INDEX IF EXISTS "orders_ordernumber_unique" RENAME TO "orders_orderNumber_key";

-- Order numbers start at 10,001. If orders already exist above that, continue after the highest one.
-- The sequence is looked up from the column itself, so this works whatever the sequence is
-- called, and fails loudly (instead of silently doing nothing) if there is none.
DO $$
DECLARE
  seq text;
BEGIN
  seq := pg_get_serial_sequence('"orders"', 'orderNumber');

  IF seq IS NULL THEN
    SELECT substring(pg_get_expr(d.adbin, d.adrelid) FROM 'nextval\(''([^'']+)''')
      INTO seq
      FROM pg_attrdef d
      JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
     WHERE d.adrelid = '"orders"'::regclass
       AND a.attname = 'orderNumber';
  END IF;

  IF seq IS NULL THEN
    RAISE EXCEPTION 'orders."orderNumber" has no sequence default; cannot set the starting order number';
  END IF;

  PERFORM setval(
    seq::regclass,
    GREATEST(10000, COALESCE((SELECT MAX("orderNumber") FROM "orders"), 0)),
    true
  );
END $$;
