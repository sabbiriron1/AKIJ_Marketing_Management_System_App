-- ---------------------------------------------------------------------------
-- KPI report approval (kpi.js, My KPIs). The KPI figures themselves are still
-- saved by the KPI Apps Script (the Google Sheet). This file holds the
-- approval state per person, per month, per KPI, in Supabase:
--
--   submitted → approved → locked
--        │          │
--        └─ revision ┘ (the person resubmits → back to submitted)
--
--   submitted  the person reported the KPI; waiting for the supervisor
--   revision   the supervisor asked for changes (note required); the person
--              resubmits to send it back
--   approved   the supervisor approved it; the person may still resubmit
--              (which sends it back to submitted)
--   locked     Strategic Planning locked the month; nobody can change it
--              except Strategic Planning, who can reopen it with a reason
--
-- Approver = the recorded supervisor of the person (by name, as in movement.sql).
-- With no supervisor on file, Strategic Planning and the System Admin decide.
-- Run after schema.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------

create table if not exists public.kpi_approvals (
  id              text primary key default gen_random_uuid()::text,
  enroll          text not null references public.employees(enroll) on delete cascade,
  emp_name        text,
  month           date not null check (month = date_trunc('month', month)::date),
  kpi_code        text not null check (char_length(kpi_code) between 1 and 60),
  kpi_name        text check (char_length(kpi_name) <= 300),
  unit            text check (char_length(unit) <= 40),
  target          text check (char_length(target) <= 60),
  actual          text not null check (char_length(actual) between 1 and 60),
  status          text not null default 'submitted'
                  check (status in ('submitted','revision','approved','locked')),
  approver_enroll text references public.employees(enroll) on delete set null,  -- null = Strategic Planning / admin
  submitted_at    timestamptz not null default now(),
  decided_by      text,
  decided_at      timestamptz,
  decision_note   text check (char_length(decision_note) <= 1000),
  reopen_reason   text check (char_length(reopen_reason) <= 1000),
  owner_seen_at   timestamptz,
  unique (enroll, month, kpi_code)
);
create index if not exists kpi_approvals_approver on public.kpi_approvals (approver_enroll, status);
create index if not exists kpi_approvals_month    on public.kpi_approvals (month, status);

alter table public.kpi_approvals enable row level security;

-- Read: the person, their supervisor, Strategic Planning (rows with no supervisor),
-- and oversight / leadership / admin.
drop policy if exists kpia_read on public.kpi_approvals;
create policy kpia_read on public.kpi_approvals for select to authenticated using (
  enroll = app.my_enroll() or approver_enroll = app.my_enroll()
  or (approver_enroll is null and app.my_fn() = 'sp')
  or app.sees_all());

-- Only the functions below change rows.
create or replace function app.is_sp_or_admin() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_enroll() not like 'guest:%' and (app.my_fn() = 'sp' or app.my_role() = 'admin'), false)
$$;

-- The person reports (or re-reports) their KPI figures for a month, so they go to their supervisor.
-- p_items: [{ "code", "name", "unit", "target", "actual" }, ...]. KPIs without an actual are skipped.
-- A resubmission sends an approved or revision item back to submitted. Locked items cannot change.
create or replace function public.kpi_report_submit(p_month date, p_items jsonb) returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  v_me       public.employees := app.me();
  v_appr     text;
  v_today    date := (now() at time zone 'Asia/Dhaka')::date;
  v_cur      date := date_trunc('month', v_today)::date;
  it         jsonb;
  v_code     text;
  v_actual   text;
  n          integer := 0;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can send KPIs for approval'; end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then raise exception 'Choose a month'; end if;
  if p_month not in (v_cur, (v_cur - interval '1 month')::date) then raise exception 'KPIs can be sent only for this month or the last one'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 100 then raise exception 'Send a list of up to 100 KPIs'; end if;

  if exists (select 1 from public.kpi_approvals a
             where a.enroll = v_me.enroll and a.month = p_month and a.status = 'locked'
               and a.kpi_code in (select x->>'code' from jsonb_array_elements(p_items) x)) then
    raise exception 'A KPI for this month is already locked. Ask Strategic Planning to reopen it.';
  end if;

  -- the recorded supervisor, as in movement.sql; no supervisor on file = Strategic Planning
  select s.enroll into v_appr from public.employees s
   where s.active and s.enroll <> v_me.enroll and app.norm_name(v_me.supervisor) <> ''
     and app.norm_name(s.name) = app.norm_name(v_me.supervisor)
   limit 1;

  for it in select * from jsonb_array_elements(p_items) loop
    v_code   := left(trim(coalesce(it->>'code', '')), 60);
    v_actual := left(trim(coalesce(it->>'actual', '')), 60);
    if v_code = '' or v_actual = '' then continue; end if;
    insert into public.kpi_approvals(enroll, emp_name, month, kpi_code, kpi_name, unit, target, actual, status, approver_enroll, submitted_at)
    values (v_me.enroll, v_me.name, p_month, v_code, left(coalesce(it->>'name', ''), 300), left(coalesce(it->>'unit', ''), 40),
            left(coalesce(it->>'target', ''), 60), v_actual, 'submitted', v_appr, now())
    on conflict (enroll, month, kpi_code) do update
      set actual = excluded.actual, kpi_name = excluded.kpi_name, unit = excluded.unit, target = excluded.target,
          emp_name = excluded.emp_name, approver_enroll = excluded.approver_enroll,
          status = 'submitted', submitted_at = now(), decided_by = null, decided_at = null,
          decision_note = null, owner_seen_at = null;
    n := n + 1;
  end loop;
  return n;
end $$;

-- The approver (or Strategic Planning / admin for people with no supervisor) approves or asks for revision.
-- p_decision: 'approved' or 'revision'. A revision needs a note. Nobody approves their own KPI.
create or replace function public.kpi_approval_decide(p_ids text[], p_decision text, p_note text default null)
returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  if p_decision not in ('approved','revision') then raise exception 'Unknown decision'; end if;
  if p_decision = 'revision' and nullif(trim(coalesce(p_note, '')), '') is null then
    raise exception 'Write what needs to change';
  end if;
  update public.kpi_approvals a
     set status        = p_decision,
         decided_by    = app.my_enroll(),
         decided_at    = now(),
         decision_note = nullif(trim(coalesce(p_note, '')), ''),
         owner_seen_at = null
   where a.id = any(p_ids) and a.status = 'submitted' and a.enroll <> app.my_enroll()
     and (a.approver_enroll = app.my_enroll()
          or (a.approver_enroll is null and app.my_fn() = 'sp')
          or app.my_role() = 'admin');
  get diagnostics n = row_count;
  return n;
end $$;

-- Strategic Planning locks an approved month. Submitted or revision items stay open.
create or replace function public.kpi_month_lock(p_month date) returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  if not app.is_sp_or_admin() then raise exception 'Only Strategic Planning can lock a month'; end if;
  update public.kpi_approvals set status = 'locked'
   where month = p_month and status = 'approved';
  get diagnostics n = row_count;
  return n;
end $$;

-- Strategic Planning reopens locked items for correction. A reason is required.
create or replace function public.kpi_approval_reopen(p_ids text[], p_reason text) returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  if not app.is_sp_or_admin() then raise exception 'Only Strategic Planning can reopen a locked KPI'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Write the reason for reopening'; end if;
  update public.kpi_approvals
     set status = 'submitted', reopen_reason = trim(p_reason), decided_by = null, decided_at = null,
         decision_note = null, owner_seen_at = null
   where id = any(p_ids) and status = 'locked';
  get diagnostics n = row_count;
  return n;
end $$;

-- The person marks a revision or approval as seen (so the note stops showing as new).
create or replace function public.kpi_approval_seen(p_month date) returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  update public.kpi_approvals set owner_seen_at = now()
   where enroll = app.my_enroll() and month = p_month and owner_seen_at is null
     and status in ('revision','approved');
  get diagnostics n = row_count;
  return n;
end $$;

drop trigger if exists kpi_approvals_audit on public.kpi_approvals;
create trigger kpi_approvals_audit after insert or update or delete on public.kpi_approvals
  for each row execute function app.audit();

grant select on public.kpi_approvals to authenticated;
revoke all on public.kpi_approvals from anon;
revoke execute on function app.is_sp_or_admin() from public, anon;
grant execute on function app.is_sp_or_admin() to authenticated;
revoke execute on function public.kpi_report_submit(date, jsonb) from public, anon;
revoke execute on function public.kpi_approval_decide(text[], text, text) from public, anon;
revoke execute on function public.kpi_month_lock(date) from public, anon;
revoke execute on function public.kpi_approval_reopen(text[], text) from public, anon;
revoke execute on function public.kpi_approval_seen(date) from public, anon;
grant execute on function public.kpi_report_submit(date, jsonb) to authenticated;
grant execute on function public.kpi_approval_decide(text[], text, text) to authenticated;
grant execute on function public.kpi_month_lock(date) to authenticated;
grant execute on function public.kpi_approval_reopen(text[], text) to authenticated;
grant execute on function public.kpi_approval_seen(date) to authenticated;

-- Check: the table, its read rule and the five functions are in place
select 'kpi_approvals' as item, count(*)::text as detail from public.kpi_approvals
union all
select 'policy ' || policyname, cmd from pg_policies where tablename = 'kpi_approvals'
union all
select 'function ' || p.proname, 'ok' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('kpi_report_submit','kpi_approval_decide','kpi_month_lock','kpi_approval_reopen','kpi_approval_seen');
