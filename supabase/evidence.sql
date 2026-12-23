-- ---------------------------------------------------------------------------
-- Evidence requests (evidence.js, MAYA). Strategic Planning, the CBDO and the
-- System Admin can ask anyone to add evidence to an activity they marked
-- done without it — a revision request for evidence. The person asked sees
-- it in the bell; it closes by itself once they save evidence on the
-- activity. The person who asked can withdraw it while it is open.
-- One row per activity (and day, for repeating work) per person.
-- Run after schema.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------
create table if not exists public.evidence_requests (
  id           text primary key default gen_random_uuid()::text,
  from_enroll  text not null references public.employees(enroll),
  to_enroll    text not null references public.employees(enroll) on delete cascade,
  cal_id       text not null check (char_length(cal_id) between 1 and 120),
  occ_date     date,
  activity     text not null check (char_length(trim(activity)) between 1 and 300),
  note         text check (char_length(note) <= 1000),
  status       text not null default 'open' check (status in ('open','done','cancelled')),
  evidence     text check (char_length(evidence) <= 2000),
  created_at   timestamptz not null default now(),
  done_at      timestamptz
);
create index if not exists evidence_requests_to   on public.evidence_requests (to_enroll, status);
create index if not exists evidence_requests_from on public.evidence_requests (from_enroll, status);
-- no second open request for the same activity and day
create unique index if not exists evidence_requests_open_once
  on public.evidence_requests (to_enroll, cal_id, coalesce(occ_date, '1900-01-01'::date)) where status = 'open';

-- Who may ask: Strategic Planning (function sp), the Office of the CBDO, the System Admin
create or replace function app.can_ask_evidence() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_enroll() not like 'guest:%'
    and (app.my_fn() in ('sp', 'cbdo') or app.my_role() = 'admin'), false)
$$;

-- Rules:
--   read     — the person who asked, the person asked, and oversight / leadership / admin
--   ask      — Strategic Planning, the CBDO or the admin, about another active employee, as a new open request
--   answer   — only the person asked, through public.evidence_request_done() (evidence required)
--   withdraw — only the person who asked, through public.evidence_request_cancel()
alter table public.evidence_requests enable row level security;
drop policy if exists er_read   on public.evidence_requests;
drop policy if exists er_insert on public.evidence_requests;
create policy er_read on public.evidence_requests for select to authenticated using (
  from_enroll = app.my_enroll() or to_enroll = app.my_enroll() or app.sees_all());
create policy er_insert on public.evidence_requests for insert to authenticated with check (
  from_enroll = app.my_enroll() and app.can_ask_evidence()
  and to_enroll <> from_enroll
  and exists (select 1 from public.employees t where t.enroll = to_enroll and t.active)
  and status = 'open' and done_at is null and evidence is null);

create or replace function public.evidence_request_done(p_id text, p_evidence text) returns public.evidence_requests
language sql volatile security definer set search_path = public, app as $$
  update public.evidence_requests set status = 'done', evidence = left(trim(p_evidence), 2000), done_at = now()
  where id = p_id and to_enroll = app.my_enroll() and status = 'open'
    and char_length(trim(coalesce(p_evidence, ''))) > 0
  returning *
$$;
create or replace function public.evidence_request_cancel(p_id text) returns public.evidence_requests
language sql volatile security definer set search_path = public, app as $$
  update public.evidence_requests set status = 'cancelled', done_at = now()
  where id = p_id and from_enroll = app.my_enroll() and status = 'open'
  returning *
$$;

grant select, insert on public.evidence_requests to authenticated;
revoke all on public.evidence_requests from anon;
revoke execute on function app.can_ask_evidence() from public, anon;
grant execute on function app.can_ask_evidence() to authenticated;
revoke execute on function public.evidence_request_done(text, text) from public, anon;
revoke execute on function public.evidence_request_cancel(text) from public, anon;
grant execute on function public.evidence_request_done(text, text) to authenticated;
grant execute on function public.evidence_request_cancel(text) to authenticated;

drop trigger if exists evidence_requests_audit on public.evidence_requests;
create trigger evidence_requests_audit after insert or update or delete on public.evidence_requests
  for each row execute function app.audit();

-- Live notifications (Supabase Realtime); row security still decides who gets what.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'evidence_requests') then
    alter publication supabase_realtime add table public.evidence_requests;
  end if;
end $$;

-- Check: the two rules are in place
select policyname, cmd from pg_policies where tablename = 'evidence_requests' order by policyname;
