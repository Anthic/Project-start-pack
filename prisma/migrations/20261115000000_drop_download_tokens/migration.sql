-- Receipts carry no download links any more (the client sends them by hand),
-- so the download token table is not used.
DROP TABLE IF EXISTS "download_tokens";
