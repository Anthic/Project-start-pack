-- Foreign keys that were read on every order page without an index.
CREATE INDEX IF NOT EXISTS "order_items_orderId_idx" ON "order_items"("orderId");
CREATE INDEX IF NOT EXISTS "order_items_catalogItemId_idx" ON "order_items"("catalogItemId");
CREATE INDEX IF NOT EXISTS "payments_orderId_idx" ON "payments"("orderId");
