-- One account per email: store emails trimmed and lower-case, and make the database enforce it.
-- The existing UNIQUE index on users.email then also means "unique ignoring case".
-- (A CHECK constraint is used instead of a lower(email) index so Prisma's schema diff does not fight it.)

-- 1) Stop with a clear message if two accounts only differ by case/spaces. They need a human decision
--    (which one is the real owner?), so this migration will not guess or delete anyone.
DO $$
DECLARE dup text;
BEGIN
  SELECT string_agg(e, ', ') INTO dup FROM (
    SELECT array_to_string(array_agg(email ORDER BY "createdAt"), ' | ') AS e
    FROM users
    GROUP BY lower(btrim(email))
    HAVING count(*) > 1
    LIMIT 20
  ) t;
  IF dup IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate accounts that differ only by letter case or spaces: %. Merge or delete the extra ones, then run the migration again.', dup;
  END IF;
END $$;

-- 2) Normalise what is already stored
UPDATE users SET email = lower(btrim(email)) WHERE email <> lower(btrim(email));

-- 3) Enforce it from now on
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_email_normalized_chk') THEN
    ALTER TABLE users
      ADD CONSTRAINT users_email_normalized_chk CHECK (email = lower(btrim(email)));
  END IF;
END $$;
