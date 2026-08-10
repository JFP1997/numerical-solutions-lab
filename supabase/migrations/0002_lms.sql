-- ============================================================
-- LMS upgrade: activities catalog + per-activity progress
-- Apply with:  supabase db push
-- ============================================================

-- Activity catalog. `definition` is a JSON object following
-- ACTIVITY-SCHEMA.md (an AI-authorable format — Gemini/ChatGPT can
-- produce valid definitions). Two kinds are supported:
--   'linear-system' — uses the built-in numerical solver engine
--                     (solver: cramers|gaussian|gaussjordan|jacobi|seidel)
--   'quiz'          — generic step-by-step Q&A (numbers, text, choices)
create table if not exists public.activities (
  id          bigserial primary key,
  slug        text unique not null,                -- machine key (also used as the attempt "method")
  title       text not null,
  description text not null default '',
  icon        text not null default '▸',
  color       text not null default '#4f46e5',
  kind        text not null default 'linear-system' check (kind in ('linear-system','quiz')),
  definition  jsonb not null default '{}',
  status      text not null default 'active' check (status in ('active','archived')),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

-- Per-student progress for ANY activity (dynamic, unlike the old
-- fixed-column module_status which is kept only for legacy rows).
create table if not exists public.activity_progress (
  student_id text not null references public.accounts(id) on delete cascade,
  activity   text not null references public.activities(slug) on delete cascade,
  status     text not null default 'Pending' check (status in ('Pending','In Progress','Finished')),
  score      integer,
  updated_at timestamptz not null default now(),
  primary key (student_id, activity)
);

create index if not exists idx_activity_progress_student on public.activity_progress (student_id);

alter table public.activities       enable row level security;
alter table public.activity_progress enable row level security;

create policy "authenticated all activities"        on public.activities        for all using (auth.role() = 'authenticated');
create policy "authenticated all activity_progress" on public.activity_progress for all using (auth.role() = 'authenticated');
