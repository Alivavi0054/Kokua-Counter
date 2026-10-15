-- New role: the manager of one eatery. It is added in its own migration because Postgres does not
-- allow a new enum value to be used in the same transaction that adds it (0019 uses it).
--
-- Roles after this change:
--   admin         owner admin: runs the whole program
--   eatery_admin  manages one eatery: payouts setup, its daily meal limit, its staff, its reports
--   eatery        eatery staff: scans meal passes for one eatery, nothing else
--   student       unchanged
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'eatery_admin';
