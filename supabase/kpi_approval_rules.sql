-- ---------------------------------------------------------------------------
-- KPI approval rules: the 3-working-day deadline, escalation to the
-- supervisor's supervisor, and delegation while the approver is away.
-- Run after kpi_approvals.sql. Safe to run more than once.
--
--   Deadline    a submitted KPI report is due for a decision 3 working days after
--               it was sent (Friday and Saturday are not working days; public
--               holidays are not yet excluded: see open decision D5).
--   Escalation  an overdue report moves once to the approver's supervisor. If that
--               person has no supervisor on file, it goes to Strategic Planning.
--               Run hourly by pg_cron when it is enabled; see the end of this file.
--   Delegation  an approver can name one delegate for a period (up to 90 days).
--               The delegate can decide that approver's reports during the period.
--               Strategic Planning and admins can always decide.
-- ---------------------------------------------------------------------------

alter table public.kpi_approvals add column if not exists due_at       timestamptz;
alter table public.kpi_approvals add column if not exists escalated_at timestamptz;
alter table public.kpi_approvals add column if not exists escalated_from text;

-- Reports sent before this file ran get their deadline from when they were sent.
update public.kpi_approvals set due_at = submitted_at + interval '3 days'
 where due_at is null and status = 'submitted';

-- ---------- working days ----------
-- Adds n working days (Friday and Saturday excluded), in Dhaka time.
create or replace function app.add_working_days(p_from timestamptz, p_days integer) returns timestamptz
language plpgsql stable set search_path = public, app as $$
declare
  d date := (p_from at time zone 'Asia/Dhaka')::date;
  t time := (p_from at time zone 'Asia/Dhaka')::time;
  n  integer := 0;
begin
  while n < p_days loop
    d := d + 1;
    if extract(isodow from d) not in (5, 6) then n := n + 1; end if;
  end loop;
  return (d + t) at time zone 'Asia/Dhaka';
end $$;

-- ---------- delegation ----------
create table if not exists public.kpi_delegations (
  id              text primary key default gen_random_uuid()::text,
  approver_enroll text not null references public.employees(enroll) on delete cascade,
  delegate_enroll text not null references public.employees(enroll) on delete cascade,
  starts_on       date not null,
  ends_on         date not null,
  created_at      timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (delegate_enroll <> approver_enroll)
);
create index if not exists kpi_delegations_approver on public.kpi_delegations (approver_enroll, ends_on);
create index if not exists kpi_delegations_delegate on public.kpi_delegations (delegate_enroll, ends_on);
alter table public.kpi_delegations enable row level security;

drop policy if exists kpid_read on public.kpi_delegations;
create policy kpid_read on public.kpi_delegations for select to authenticated using (
  approver_enroll = app.my_enroll() or delegate_enroll = app.my_enroll() or app.sees_all());

-- May the signed-in person decide a report that is sent to p_approver?
-- The approver themself, their active delegate, admin; and Strategic Planning for reports with no approver.
create or replace function app.can_decide_kpi(p_approver text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_enroll() not like 'guest:%' and (
      app.my_role() = 'admin'
      or (p_approver is null and app.my_fn() = 'sp')
      or (p_approver is not null and (
            p_approver = app.my_enroll()
            or exists (select 1 from public.kpi_delegations d
                        where d.approver_enroll = p_approver and d.delegate_enroll = app.my_enroll()
                          and (now() at time zone 'Asia/Dhaka')::date between d.starts_on and d.ends_on)))
  ), false)
$$;

-- The approver names one delegate for a period. This replaces their current and future delegation.
create or replace function public.kpi_delegate_set(p_delegate text, p_from date, p_to date) returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  v_me    public.employees := app.me();
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can name a delegate'; end if;
  if p_delegate is null or p_delegate = v_me.enroll then raise exception 'Choose someone other than yourself'; end if;
  if not exists (select 1 from public.employees e where e.enroll = p_delegate and e.active) then
    raise exception 'The delegate is not an active employee';
  end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a valid period'; end if;
  if p_to < v_today then raise exception 'The period has already ended'; end if;
  if p_to - p_from > 90 then raise exception 'A delegation can cover at most 90 days'; end if;

  delete from public.kpi_delegations where approver_enroll = v_me.enroll and ends_on >= v_today;
  insert into public.kpi_delegations(approver_enroll, delegate_enroll, starts_on, ends_on)
  values (v_me.enroll, p_delegate, greatest(p_from, v_today), p_to);
  return 1;
end $$;

-- The approver ends their current and future delegation.
create or replace function public.kpi_delegate_clear() returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  delete from public.kpi_delegations
   where approver_enroll = app.my_enroll() and ends_on >= (now() at time zone 'Asia/Dhaka')::date;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- the queue this person can decide ----------
create or replace function public.kpi_queue() returns setof public.kpi_approvals
language sql stable security definer set search_path = public, app as $$
  select a.* from public.kpi_approvals a
  where a.status = 'submitted' and a.enroll <> app.my_enroll() and app.can_decide_kpi(a.approver_enroll)
  order by a.due_at nulls last, a.submitted_at
  limit 500
$$;

-- ---------- sending a report: now with a deadline ----------
-- Same rules as kpi_approvals.sql, plus due_at = 3 working days from now.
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
  v_due      timestamptz := app.add_working_days(now(), 3);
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

  select s.enroll into v_appr from public.employees s
   where s.active and s.enroll <> v_me.enroll and app.norm_name(v_me.supervisor) <> ''
     and app.norm_name(s.name) = app.norm_name(v_me.supervisor)
   limit 1;

  for it in select * from jsonb_array_elements(p_items) loop
    v_code   := left(trim(coalesce(it->>'code', '')), 60);
    v_actual := left(trim(coalesce(it->>'actual', '')), 60);
    if v_code = '' or v_actual = '' then continue; end if;
    insert into public.kpi_approvals(enroll, emp_name, month, kpi_code, kpi_name, unit, target, actual, status,
                                     approver_enroll, submitted_at, due_at)
    values (v_me.enroll, v_me.name, p_month, v_code, left(coalesce(it->>'name', ''), 300), left(coalesce(it->>'unit', ''), 40),
            left(coalesce(it->>'target', ''), 60), v_actual, 'submitted', v_appr, now(), v_due)
    on conflict (enroll, month, kpi_code) do update
      set actual = excluded.actual, kpi_name = excluded.kpi_name, unit = excluded.unit, target = excluded.target,
          emp_name = excluded.emp_name, approver_enroll = excluded.approver_enroll,
          status = 'submitted', submitted_at = now(), due_at = excluded.due_at,
          decided_by = null, decided_at = null, decision_note = null, owner_seen_at = null,
          escalated_at = null, escalated_from = null;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- deciding: the approver, their delegate, Strategic Planning (no approver) or admin ----------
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
     and app.can_decide_kpi(a.approver_enroll);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- escalation: run by pg_cron (below), not by people ----------
-- An overdue report (no decision by due_at) moves once to the approver's supervisor.
-- With no supervisor above, it goes to Strategic Planning (approver = null).
create or replace function public.kpi_escalate_overdue() returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  with due as (
    select a.id, a.approver_enroll as cur,
           (select s.enroll
              from public.employees e
              join public.employees s on app.norm_name(s.name) = app.norm_name(e.supervisor)
             where e.enroll = a.approver_enroll and s.active and s.enroll <> a.enroll
               and app.norm_name(e.supervisor) <> ''
             limit 1) as nxt
      from public.kpi_approvals a
     where a.status = 'submitted' and a.due_at < now()
       and a.escalated_at is null and a.approver_enroll is not null
  )
  update public.kpi_approvals a
     set escalated_from  = d.cur,
         approver_enroll = d.nxt,
         escalated_at    = now()
    from due d
   where a.id = d.id;
  get diagnostics n = row_count;
  return n;
end $$;

drop trigger if exists kpi_delegations_audit on public.kpi_delegations;
create trigger kpi_delegations_audit after insert or update or delete on public.kpi_delegations
  for each row execute function app.audit();

grant select on public.kpi_delegations to authenticated;
revoke all on public.kpi_delegations from anon;
revoke execute on function app.add_working_days(timestamptz, integer) from public, anon;
revoke execute on function app.can_decide_kpi(text) from public, anon;
grant execute on function app.add_working_days(timestamptz, integer) to authenticated;
grant execute on function app.can_decide_kpi(text) to authenticated;
revoke execute on function public.kpi_delegate_set(text, date, date) from public, anon;
revoke execute on function public.kpi_delegate_clear() from public, anon;
revoke execute on function public.kpi_queue() from public, anon;
revoke execute on function public.kpi_report_submit(date, jsonb) from public, anon;
revoke execute on function public.kpi_approval_decide(text[], text, text) from public, anon;
revoke execute on function public.kpi_escalate_overdue() from public, anon, authenticated;
grant execute on function public.kpi_delegate_set(text, date, date) to authenticated;
grant execute on function public.kpi_delegate_clear() to authenticated;
grant execute on function public.kpi_queue() to authenticated;
grant execute on function public.kpi_report_submit(date, jsonb) to authenticated;
grant execute on function public.kpi_approval_decide(text[], text, text) to authenticated;

-- ---------- hourly escalation ----------
-- Needs the pg_cron extension (Supabase → Database → Extensions → pg_cron, then run this file again).
-- Without it, run  select public.kpi_escalate_overdue();  in the SQL Editor to escalate by hand.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.schedule('kpi-escalate-hourly', '0 * * * *', 'select public.kpi_escalate_overdue()')$q$;
  end if;
end $$;

-- Check: the new objects are in place
select 'kpi_delegations' as item, count(*)::text as detail from public.kpi_delegations
union all
select 'function ' || p.proname, 'ok' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('kpi_queue','kpi_delegate_set','kpi_delegate_clear','kpi_escalate_overdue')
union all
select 'pg_cron', case when exists (select 1 from pg_extension where extname = 'pg_cron') then 'enabled' else 'not enabled: escalation runs by hand' end;
