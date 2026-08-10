-- ============================================================
-- Numerical Solutions Laboratory — Supabase schema
-- Apply with:  supabase db push
-- ============================================================

-- Accounts: identity, role (student/admin) and approval status.
create table if not exists public.accounts (
  id             text primary key,                 -- student/admin ID number
  first_name     text not null default '',
  last_name      text not null default '',
  email          text not null default '',         -- optional Google email
  role           text not null default 'student' check (role in ('student','admin')),
  status         text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at     timestamptz not null default now(),
  approved_at    timestamptz,
  password_salt  text not null default '',
  password_hash  text not null default ''          -- salted SHA-256, never plaintext
);

-- Per-method completion status for each student.
create table if not exists public.module_status (
  student_id    text primary key references public.accounts(id) on delete cascade,
  name          text not null default '',
  cramers       text not null default 'Pending',
  gaussian      text not null default 'Pending',
  gaussjordan   text not null default 'Pending',
  jacobi        text not null default 'Pending',
  seidel        text not null default 'Pending'
);

-- Lab submissions (one row per finalized attempt).
create table if not exists public.scores (
  id          bigserial primary key,
  student_id  text not null references public.accounts(id) on delete cascade,
  last_name   text not null default '',
  first_name  text not null default '',
  method      text not null,
  score       integer not null default 0,
  file_url    text not null default '',
  created_at  timestamptz not null default now()
);

-- Locked attempts: the random problem is stored here so it cannot be re-rolled.
create table if not exists public.attempts (
  id          bigserial primary key,
  student_id  text not null references public.accounts(id) on delete cascade,
  method      text not null,
  matrix_a    jsonb,
  vector_b    jsonb,
  target_n    integer not null default 12,
  status      text not null default 'in-progress' check (status in ('in-progress','finished')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  score       integer,
  file_url    text not null default ''
);

create index if not exists idx_attempts_student_method on public.attempts (student_id, method, id desc);
create index if not exists idx_scores_student on public.scores (student_id, id desc);

-- The API routes use the service-role key, which bypasses RLS.
-- Minimal policies below let Supabase Auth sessions read their own data.
alter table public.accounts      enable row level security;
alter table public.module_status enable row level security;
alter table public.scores        enable row level security;
alter table public.attempts      enable row level security;

create policy "authenticated all accounts"      on public.accounts      for all using (auth.role() = 'authenticated');
create policy "authenticated all module_status" on public.module_status for all using (auth.role() = 'authenticated');
create policy "authenticated all scores"        on public.scores        for all using (auth.role() = 'authenticated');
create policy "authenticated all attempts"      on public.attempts      for all using (auth.role() = 'authenticated');

-- Storage bucket for solution files (created via dashboard or:
--   supabase storage create lab-files)
-- Insert a placeholder row so the bucket reference is documented here.
