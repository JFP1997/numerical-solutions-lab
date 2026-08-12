-- ============================================================
-- 0005 — Profiles, topics, usage instructions, stop-timer,
--        password resets, practice attempts, and reviews.
-- Apply with:  supabase db push
-- ============================================================

-- Accounts: profile picture + last-updated for the profile editor.
alter table public.accounts add column if not exists avatar_url    text not null default '';
alter table public.accounts add column if not exists updated_at    timestamptz not null default now();

-- Activities: human-friendly "topic" grouping (admin-customizable, e.g.
-- "System of Linear Equations") and per-activity usage instructions shown in
-- the "i" info modal. `kind` stays internal (linear-system vs quiz engine).
alter table public.activities add column if not exists topic               text not null default 'System of Linear Equations';
alter table public.activities add column if not exists usage_instructions  text not null default '';

-- Attempts: when the student pressed "Stop timer" after finishing the last
-- step (gives them unlimited time to upload). Expiry is bypassed once set.
alter table public.attempts add column if not exists timer_stopped_at timestamptz;

-- Password reset tokens (custom email flow, minimal admin involvement).
create table if not exists public.password_resets (
  id          bigserial primary key,
  account_id  text not null references public.accounts(id) on delete cascade,
  token       text not null unique,
  expires_at  timestamptz not null,
  used        boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists idx_password_resets_token on public.password_resets (token);

-- Practice-mode attempts — unlimited, no timer, no upload; NEVER counted in
-- the real module results.
create table if not exists public.practice_attempts (
  id          bigserial primary key,
  student_id  text not null references public.accounts(id) on delete cascade,
  activity    text not null,
  matrix_a    jsonb,
  vector_b    jsonb,
  target_n    integer not null default 12,
  score       integer,
  answers     jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index if not exists idx_practice_student on public.practice_attempts (student_id, activity, id desc);

-- Student reviews / recommendations.
create table if not exists public.reviews (
  id          bigserial primary key,
  student_id  text not null references public.accounts(id) on delete cascade,
  name        text not null default '',
  rating      integer not null default 5 check (rating between 1 and 5),
  comment     text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists idx_reviews_created on public.reviews (id desc);

alter table public.password_resets   enable row level security;
alter table public.practice_attempts enable row level security;
alter table public.reviews           enable row level security;
create policy "authenticated all password_resets"   on public.password_resets   for all using (auth.role() = 'authenticated');
create policy "authenticated all practice_attempts" on public.practice_attempts for all using (auth.role() = 'authenticated');
create policy "authenticated all reviews"           on public.reviews           for all using (auth.role() = 'authenticated');
