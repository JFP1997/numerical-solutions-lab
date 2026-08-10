-- ============================================================
-- LMS rules upgrade:
--   * per-step attempt tracking (3-attempt grading with reveal)
--   * submitted answers for post-completion review
--   * per-activity attempt counter (deterministic ID-based problems)
-- The staff/admin account (username + password) is seeded by
-- `npm run db:seed` (hash is computed there, not hard-coded here).
-- ============================================================

alter table public.attempts add column if not exists step_attempts     jsonb not null default '{}';
alter table public.attempts add column if not exists submitted_answers jsonb not null default '{}';

alter table public.activity_progress add column if not exists attempt_count integer not null default 0;
