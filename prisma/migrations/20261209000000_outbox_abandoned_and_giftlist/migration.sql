-- A failed email the admin has chosen to stop retrying and stop being alerted about.
ALTER TYPE "OutboxStatus" ADD VALUE IF NOT EXISTS 'ABANDONED';

-- Free gift sign-ups agreed to the mailing list on the sign-up page. Add the ones already saved.
INSERT INTO "mailing_list_subscribers" ("id", "email", "firstName", "lastName", "source", "createdAt")
SELECT 'fg_' || md5("email"), "email", "firstName", "lastName", 'free-gift', "createdAt"
FROM "free_gift_signups"
ON CONFLICT ("email") DO NOTHING;
