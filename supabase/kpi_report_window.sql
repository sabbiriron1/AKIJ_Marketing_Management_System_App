-- ---------------------------------------------------------------------------
-- KPI reporting window.
--
-- Reporting for a month opens on a set day of that month and stays open until
-- the day before the same day of the next month. With the day set to 27:
--   December is reported from 27 December to 26 January,
--   January from 27 January to 26 February, and so on.
-- So on any date exactly one month is "open for reporting".
--
--   kpi_settings.report_open_day   1 to 28, default 27. Day 1 means each month
--                                  is reported during that same calendar month.
--   kpi_report_day_set             the System Admin changes the day.
--   app.kpi_open_month()           the month open for reporting today.
--   app.kpi_month_closed(month)    true once that month's window has passed.
--
-- "Lock KPIs of months that have ended" now means months whose reporting
-- window has passed. With the lock off, the month before the open one can
-- still be reported. The System Admin is not held to the window.
--
-- Run after kpi_reports.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------

alter table public.kpi_settings add column if not exists report_open_day integer not null default 27;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'kpi_settings_report_open_day_check') then
    alter table public.kpi_settings add constraint kpi_settings_report_open_day_check check (report_open_day between 1 and 28);
  end if;
end $$;

create or replace function app.kpi_open_day() returns integer
language sql stable security definer set search_path = public, app as $$
  select coalesce((select s.report_open_day from public.kpi_settings s where s.id = 1), 27)
$$;

-- The month whose report is open on a given day (Dhaka time).
create or replace function app.kpi_open_month(p_on date default null) returns date
language sql stable security definer set search_path = public, app as $$
  select case when extract(day from d)::int >= app.kpi_open_day()
              then date_trunc('month', d)::date
              else (date_trunc('month', d) - interval '1 month')::date end
    from (select coalesce(p_on, (now() at time zone 'Asia/Dhaka')::date) as d) x
$$;

create or replace function app.kpi_month_closed(p_month date) returns boolean
language sql stable security definer set search_path = public, app as $$
  select p_month < app.kpi_open_month()
$$;

-- May the signed-in person send or change a report for this month? Returns '' or the reason why not.
create or replace function app.kpi_report_month_block(p_month date) returns text
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_open date := app.kpi_open_month();
  v_cur  date := date_trunc('month', now() at time zone 'Asia/Dhaka')::date;
  v_day  integer := app.kpi_open_day();
  v_lock boolean := coalesce((select s.lock_previous_month from public.kpi_settings s where s.id = 1), true);
begin
  if p_month is null or p_month <> date_trunc('month', p_month)::date then return 'Choose a month'; end if;
  if coalesce(app.my_role(), '') = 'admin' then
    if p_month > v_cur or p_month < (v_open - interval '1 month')::date then return 'That month is closed for reporting.'; end if;
    return '';
  end if;
  if p_month > v_open then
    return 'Reporting for ' || to_char(p_month, 'FMMonth YYYY') || ' opens on ' || v_day || ' ' || to_char(p_month, 'FMMonth YYYY') || '.';
  end if;
  if p_month = v_open then return ''; end if;
  if not v_lock and p_month = (v_open - interval '1 month')::date then return ''; end if;
  return 'KPIs for a month that has ended are locked. Add the correction to this month''s report, or ask the System Admin.';
end $$;

-- The lock on approvals now follows the reporting window instead of the calendar month.
create or replace function app.kpi_past_month_lock() returns trigger
language plpgsql set search_path = public, app as $$
begin
  if not app.kpi_month_closed(new.month)
     or not coalesce((select s.lock_previous_month from public.kpi_settings s where s.id = 1), true) then
    return new;
  end if;
  if (tg_op = 'INSERT' or new.actual is distinct from old.actual or new.submitted_at is distinct from old.submitted_at)
     and coalesce(app.my_role(), '') <> 'admin' then
    raise exception 'KPIs for a month that has ended are locked. Add the correction to this month''s report, or ask the System Admin.';
  end if;
  -- sent back after the month's window passed: the figure cannot change, so there is no deadline and no escalation
  if new.status = 'revision' then
    new.revision_due_at := null; new.revision_escalated_at := null; new.revision_escalated_to := null;
  end if;
  return new;
end $$;

-- A month that is not open yet cannot be sent for approval either.
create or replace function app.kpi_window_guard() returns trigger
language plpgsql set search_path = public, app as $$
begin
  if new.month > app.kpi_open_month() and coalesce(app.my_role(), '') <> 'admin' then
    raise exception 'Reporting for % opens on % %.', to_char(new.month, 'FMMonth YYYY'), app.kpi_open_day(), to_char(new.month, 'FMMonth YYYY');
  end if;
  return new;
end $$;
drop trigger if exists kpi_approvals_zy_window_guard on public.kpi_approvals;
create trigger kpi_approvals_zy_window_guard before insert on public.kpi_approvals
  for each row execute function app.kpi_window_guard();

-- Only the System Admin changes the day reporting opens.
create or replace function public.kpi_report_day_set(p_day integer)
returns void
language plpgsql security definer set search_path = public, app as $$
begin
  if coalesce(app.my_role(), '') <> 'admin' or app.my_enroll() like 'guest:%' then
    raise exception 'Only the System Admin can change the KPI reporting rule';
  end if;
  if p_day is null or p_day < 1 or p_day > 28 then raise exception 'Choose a day from 1 to 28'; end if;
  update public.kpi_settings set report_open_day = p_day, updated_by = app.my_enroll(), updated_at = now() where id = 1;
end $$;

revoke execute on function public.kpi_report_day_set(integer) from public, anon;
grant execute on function public.kpi_report_day_set(integer) to authenticated;
grant execute on function app.kpi_open_day(), app.kpi_open_month(date), app.kpi_month_closed(date), app.kpi_report_month_block(date) to authenticated;

-- Check
select 'reporting opens on day' as item, app.kpi_open_day()::text as detail
union all select 'month open for reporting today', to_char(app.kpi_open_month(), 'FMMonth YYYY')
union all select 'open on 26 Dec 2026 (expect November 2026)', to_char(app.kpi_open_month(date '2026-12-26'), 'FMMonth YYYY')
union all select 'open on 27 Dec 2026 (expect December 2026)', to_char(app.kpi_open_month(date '2026-12-27'), 'FMMonth YYYY')
union all select 'open on 26 Jan 2027 (expect December 2026)', to_char(app.kpi_open_month(date '2027-01-26'), 'FMMonth YYYY')
union all select 'open on 27 Jan 2027 (expect January 2027)', to_char(app.kpi_open_month(date '2027-01-27'), 'FMMonth YYYY');
