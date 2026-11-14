-- Money is US dollars with at most two decimals (every charge is computed in whole cents).
-- Round any older value first, then let the database refuse anything else.
UPDATE "catalog_items"
   SET "price" = round("price"::numeric, 2)::double precision,
       "salePrice" = round("salePrice"::numeric, 2)::double precision
 WHERE ("price" IS NOT NULL AND "price" <> round("price"::numeric, 2)::double precision)
    OR ("salePrice" IS NOT NULL AND "salePrice" <> round("salePrice"::numeric, 2)::double precision);

UPDATE "orders"
   SET "totalAmount" = round("totalAmount"::numeric, 2)::double precision
 WHERE "totalAmount" <> round("totalAmount"::numeric, 2)::double precision;

UPDATE "order_items"
   SET "unitPrice" = round("unitPrice"::numeric, 2)::double precision
 WHERE "unitPrice" <> round("unitPrice"::numeric, 2)::double precision;

UPDATE "payments"
   SET "amount" = round("amount"::numeric, 2)::double precision
 WHERE "amount" <> round("amount"::numeric, 2)::double precision;

ALTER TABLE "catalog_items"
  ADD CONSTRAINT "catalog_items_price_two_decimals"
  CHECK (("price" IS NULL OR "price" = round("price"::numeric, 2)::double precision)
     AND ("salePrice" IS NULL OR "salePrice" = round("salePrice"::numeric, 2)::double precision));

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_total_two_decimals"
  CHECK ("totalAmount" = round("totalAmount"::numeric, 2)::double precision);

ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_unit_price_two_decimals"
  CHECK ("unitPrice" = round("unitPrice"::numeric, 2)::double precision);

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_two_decimals"
  CHECK ("amount" = round("amount"::numeric, 2)::double precision);
