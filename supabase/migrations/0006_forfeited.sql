-- Round 6 schema updates:
--   1) Allow attempts/progress to be marked FORFEITED (student left mid-module),
--      so the homepage can show "Forfeited · score%" with a Review button.
--   2) Allow flexible activity kinds (Linear System, Quiz, Lecture, Lab, Project,
--      Exam, …) instead of only 'linear-system'/'quiz'.

alter table public.attempts drop constraint if exists attempts_status_check;
alter table public.attempts add constraint attempts_status_check check (status in ('in-progress', 'finished', 'forfeited'));

alter table public.activity_progress drop constraint if exists activity_progress_status_check;
alter table public.activity_progress add constraint activity_progress_status_check check (status in ('Pending', 'In Progress', 'Finished', 'Forfeited'));

alter table public.activities drop constraint if exists activities_kind_check;
alter table public.activities add constraint activities_kind_check check (kind is not null and length(kind) between 1 and 40);
