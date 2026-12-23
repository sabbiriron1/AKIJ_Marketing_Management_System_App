-- ---------------------------------------------------------------------------
-- MAYA problem reports. Anyone signed in (guests too) can report a problem
-- to the System Admin through MAYA, the in-app assistant (maya.js). The
-- reporter sees their own reports and their status; only the System Admin
-- sees every report and can mark it in progress or resolved.
-- Run after schema.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------
create table if not exists public.maya_reports (
  id           text primary key default gen_random_uuid()::text,
  ticket       text not null unique,
  enroll       text not null default app.my_enroll(),   -- no foreign key: guests ('guest:<email>') may report too
  name         text,
  category     text not null check (category in ('Something is broken','Data looks wrong','Access / permission','Suggestion / idea','Other')),
  urgency      text not null default 'normal' check (urgency in ('low','normal','urgent')),
  page         text,
  description  text not null check (length(trim(description)) between 3 and 4000),
  user_agent   text,
  status       text not null default 'open' check (status in ('open','in_progress','resolved')),
  admin_note   text,
  resolved_by  text,
  resolved_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists maya_reports_enroll on public.maya_reports (enroll);
create index if not exists maya_reports_status on public.maya_reports (status, created_at desc);
alter table public.maya_reports enable row level security;

drop policy if exists maya_insert on public.maya_reports;
create policy maya_insert on public.maya_reports for insert to authenticated
  with check (enroll = app.my_enroll() and status = 'open' and admin_note is null and resolved_at is null);

drop policy if exists maya_read on public.maya_reports;
create policy maya_read on public.maya_reports for select to authenticated
  using (enroll = app.my_enroll() or app.my_role() = 'admin');

drop policy if exists maya_admin_update on public.maya_reports;
create policy maya_admin_update on public.maya_reports for update to authenticated
  using (app.my_role() = 'admin') with check (app.my_role() = 'admin');

grant select, insert on public.maya_reports to authenticated;
grant update (status, admin_note, resolved_by, resolved_at) on public.maya_reports to authenticated;

-- Check: the three rules are in place
select policyname, cmd from pg_policies where tablename = 'maya_reports' order by policyname;

-- ---------------------------------------------------------------------------
-- Questions MAYA could not answer: anyone signed in can log one; only admins
-- read them ("what did people ask?" in MAYA), to see what to teach her next.
-- ---------------------------------------------------------------------------
create table if not exists public.maya_questions (
  id          bigint generated always as identity primary key,
  enroll      text default app.my_enroll(),
  question    text not null check (char_length(question) <= 300),
  page        text,
  created_at  timestamptz not null default now()
);
alter table public.maya_questions enable row level security;

drop policy if exists maya_q_insert on public.maya_questions;
create policy maya_q_insert on public.maya_questions for insert to authenticated
  with check (enroll is not distinct from app.my_enroll());
drop policy if exists maya_q_read on public.maya_questions;
create policy maya_q_read on public.maya_questions for select to authenticated
  using (app.my_role() = 'admin');

grant select, insert on public.maya_questions to authenticated;
