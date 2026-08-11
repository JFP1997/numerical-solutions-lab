-- ============================================================
-- 0004 — Admin plain-text password + anti-cheat tab-switch counter
-- Apply with:  supabase db push
--   * accounts.password_plain — RAW password for staff/admin
--     accounts ONLY. Instructors can read it directly in the
--     Supabase table (and in the portal). Students keep salted
--     SHA-256 hashes (password_salt/password_hash) — never plain.
--   * attempts.tab_switches / scores.tab_switches — how many
--     times the student switched away from the tab during an
--     attempt (recorded on submit AND on forfeit).
-- ============================================================

alter table public.accounts add column if not exists password_plain text not null default '';

alter table public.attempts add column if not exists tab_switches integer not null default 0;
alter table public.scores   add column if not exists tab_switches integer not null default 0;
