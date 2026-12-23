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

-- Admins can clear a question from the log once they've taught the answer.
drop policy if exists maya_q_admin_delete on public.maya_questions;
create policy maya_q_admin_delete on public.maya_questions for delete to authenticated
  using (app.my_role() = 'admin');
grant delete on public.maya_questions to authenticated;

-- ---------------------------------------------------------------------------
-- Answers admins teach MAYA ("teach" in MAYA). Everyone signed in reads them,
-- so one admin's answer reaches every user; only admins add, edit or remove.
-- ---------------------------------------------------------------------------
create table if not exists public.maya_answers (
  id          bigint generated always as identity primary key,
  question    text not null check (char_length(trim(question)) between 2 and 300),
  keywords    text check (char_length(keywords) <= 600),        -- other ways to ask, comma separated
  answer      text not null check (char_length(trim(answer)) between 1 and 2000),
  created_by  text default app.my_enroll(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.maya_answers enable row level security;

drop policy if exists maya_a_read on public.maya_answers;
create policy maya_a_read on public.maya_answers for select to authenticated using (true);
drop policy if exists maya_a_admin_write on public.maya_answers;
create policy maya_a_admin_write on public.maya_answers for all to authenticated
  using (app.my_role() = 'admin') with check (app.my_role() = 'admin');

grant select, insert, update, delete on public.maya_answers to authenticated;

-- ---------------------------------------------------------------------------
-- 👍 / 👎 on MAYA's answers. Anyone signed in can rate; only admins read the
-- ratings ("answer ratings" in MAYA).
-- ---------------------------------------------------------------------------
create table if not exists public.maya_feedback (
  id          bigint generated always as identity primary key,
  enroll      text default app.my_enroll(),
  question    text not null check (char_length(question) <= 300),
  answer      text check (char_length(answer) <= 500),
  vote        smallint not null check (vote in (-1, 1)),
  source      text check (char_length(source) <= 40),
  page        text,
  created_at  timestamptz not null default now()
);
create index if not exists maya_feedback_at on public.maya_feedback (created_at desc);
alter table public.maya_feedback enable row level security;

drop policy if exists maya_f_insert on public.maya_feedback;
create policy maya_f_insert on public.maya_feedback for insert to authenticated
  with check (enroll is not distinct from app.my_enroll());
drop policy if exists maya_f_read on public.maya_feedback;
create policy maya_f_read on public.maya_feedback for select to authenticated
  using (app.my_role() = 'admin');

grant select, insert on public.maya_feedback to authenticated;

-- Check: every MAYA rule (expect 3 reports, 3 questions, 2 answers, 2 feedback)
select tablename, policyname, cmd from pg_policies
where tablename in ('maya_reports', 'maya_questions', 'maya_answers', 'maya_feedback')
order by tablename, policyname;
