-- ---------------------------------------------------------------------------
-- The first month KPIs are reported for. KPIs and targets start in December
-- 2026, so nothing can be filed for an earlier month, by anyone, the System
-- Admin included. Without this, November 2026 was "the open month" until
-- 27 December and an employee could file a November report with no target.
--
-- Run after kpi_report_window.sql. Safe to run again.
-- ---------------------------------------------------------------------------

alter table public.kpi_settings add column if not exists first_month date not null default date '2026-12-01';
alter table public.kpi_settings drop constraint if exists kpi_settings_first_month_check;
alter table public.kpi_settings add constraint kpi_settings_first_month_check check (first_month = date_trunc('month', first_month)::date);

create or replace function app.kpi_first_month() returns date
language sql stable security definer set search_path = public, app as $$
  select coalesce((select s.first_month from public.kpi_settings s where s.id = 1), date '2026-12-01')
$$;

-- May the signed-in person send or change a report for this month? Returns '' or the reason why not.
-- Same as in kpi_report_window.sql, plus: nothing before the first month.
create or replace function app.kpi_report_month_block(p_month date) returns text
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_open  date := app.kpi_open_month();
  v_cur   date := date_trunc('month', now() at time zone 'Asia/Dhaka')::date;
  v_day   integer := app.kpi_open_day();
  v_first date := app.kpi_first_month();
  v_lock  boolean := coalesce((select s.lock_previous_month from public.kpi_settings s where s.id = 1), true);
begin
  if p_month is null or p_month <> date_trunc('month', p_month)::date then return 'Choose a month'; end if;
  if p_month < v_first then
    return 'KPI reporting starts with ' || to_char(v_first, 'FMMonth YYYY') || '. Nothing can be reported for an earlier month.';
  end if;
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

-- Sending for approval follows the same two rules: not before the first month, and not before the month opens.
create or replace function app.kpi_window_guard() returns trigger
language plpgsql set search_path = public, app as $$
begin
  if new.month < app.kpi_first_month() then
    raise exception 'KPI reporting starts with %. Nothing can be reported for an earlier month.', to_char(app.kpi_first_month(), 'FMMonth YYYY');
  end if;
  if new.month > app.kpi_open_month() and coalesce(app.my_role(), '') <> 'admin' then
    raise exception 'Reporting for % opens on % %.', to_char(new.month, 'FMMonth YYYY'), app.kpi_open_day(), to_char(new.month, 'FMMonth YYYY');
  end if;
  return new;
end $$;

revoke execute on function app.kpi_first_month() from public, anon;
grant execute on function app.kpi_first_month() to authenticated;

-- Check
select 'first reporting month' as item, to_char(first_month, 'FMMonth YYYY') as detail from public.kpi_settings where id = 1
union all select 'function ' || proname, 'ok' from pg_proc where proname in ('kpi_first_month', 'kpi_report_month_block', 'kpi_window_guard');
