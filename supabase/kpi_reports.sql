-- ---------------------------------------------------------------------------
-- KPI reports in the MMS: step 2 of moving KPI data out of the Google Sheet.
--
--   kpi_reports       one row per person, KPI and month: the achievement, the
--                     activities with their evidence links, and the plan for
--                     the next three months. The score is worked out here:
--                       achievement % = achievement / target
--                                       (target / achievement when lower is better)
--                       counted %     = achievement %, at most 100%
--                       weighted score = counted % x the KPI's weight
--   kpi_report_save   the only way to write a report: your own, for this month
--                     or the last one, never for a locked month.
--   kpi_settings.source   where the app reads and saves KPI reports:
--                     'sheet' (the Google Sheet, as before) or 'mms' (here).
--                     The System Admin switches it in the Admin Panel.
--
-- Run after kpi_read_speed.sql. Safe to run more than once. Nothing changes in
-- the app until the System Admin switches the source to the MMS.
-- ---------------------------------------------------------------------------

alter table public.kpi_settings add column if not exists source text not null default 'sheet';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'kpi_settings_source_check') then
    alter table public.kpi_settings add constraint kpi_settings_source_check check (source in ('sheet', 'mms'));
  end if;
end $$;

-- the order KPIs appear in on the report form (the sheet's row order)
alter table public.kpi_defs add column if not exists sort_order integer;

create or replace function app.kpi_pct(p_dir text, p_target numeric, p_ach numeric) returns numeric
language sql immutable as $$
  select case
    when p_target is null or p_ach is null then null
    when lower(coalesce(p_dir, '')) = 'min' then case when p_ach = 0 then null else p_target / p_ach end
    else case when p_target = 0 then null else p_ach / p_target end
  end
$$;

create table if not exists public.kpi_reports (
  id            uuid primary key default gen_random_uuid(),
  enroll        text not null,
  code          text not null,
  month         date not null check (month = date_trunc('month', month)::date),
  emp_name      text not null default '',
  wing          text not null default '',
  kpi_name      text not null default '',
  uom           text not null default '',
  direction     text not null default 'Max',
  target        numeric,
  achievement   numeric,
  weight        numeric,
  plan1         numeric,
  plan2         numeric,
  plan3         numeric,
  acts          jsonb not null default '[]'::jsonb,   -- [{adate, edate, act, evid}]
  manager_check text not null default '',
  remarks       text not null default '',
  submitted_by  text,
  submitted_at  timestamptz not null default now(),
  pct           numeric generated always as (app.kpi_pct(direction, target, achievement)) stored,
  counted_pct   numeric generated always as (
                  case when app.kpi_pct(direction, target, achievement) is null then null
                       else least(app.kpi_pct(direction, target, achievement), 1) end) stored,
  weighted      numeric generated always as (
                  case when app.kpi_pct(direction, target, achievement) is null or weight is null then null
                       else least(app.kpi_pct(direction, target, achievement), 1) * weight end) stored,
  unique (enroll, code, month)
);
create index if not exists kpi_reports_month on public.kpi_reports (month);

alter table public.kpi_reports enable row level security;
drop policy if exists kpirep_read on public.kpi_reports;
create policy kpirep_read on public.kpi_reports for select to authenticated using (
  enroll = (select app.my_enroll()) or (select app.sees_all())
  or enroll in (select app.my_report_enrolls()));

-- Save your own report for a month. p_entries: [{code, ach, plans: [a, b, c], acts: [{adate, edate, act, evid}]}]
create or replace function public.kpi_report_save(p_month date, p_entries jsonb)
returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  v_me   public.employees := app.me();
  v_cur  date := date_trunc('month', now() at time zone 'Asia/Dhaka')::date;
  it     jsonb;
  a      jsonb;
  d      public.kpi_defs;
  v_code text;
  v_ach  numeric;
  v_p    numeric[];
  v_acts jsonb;
  v_tgt  numeric;
  n      integer := 0;
  i      integer;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can report KPIs'; end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then raise exception 'Choose a month'; end if;
  if p_month not in (v_cur, (v_cur - interval '1 month')::date) then raise exception 'That month is closed for reporting.'; end if;
  if p_month < v_cur and coalesce(v_me.role, '') <> 'admin'
     and coalesce((select s.lock_previous_month from public.kpi_settings s where s.id = 1), true) then
    raise exception 'KPIs for a month that has ended are locked. Add the correction to this month''s report, or ask the System Admin.';
  end if;
  if exists (select 1 from public.kpi_approvals x where x.enroll = v_me.enroll and x.month = p_month and x.status = 'locked') then
    raise exception 'A KPI for this month is already locked. Ask Strategic Planning to reopen it.';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) > 100 then
    raise exception 'Send a list of up to 100 KPIs';
  end if;

  for it in select * from jsonb_array_elements(p_entries) loop
    v_code := trim(coalesce(it->>'code', ''));
    select * into d from public.kpi_defs k where k.enroll = v_me.enroll and k.code = v_code and k.active;
    if not found then raise exception 'KPI % is not set for you', v_code; end if;
    begin
      v_ach := nullif(it->>'ach', '')::numeric;
      v_p := array[nullif(it->'plans'->>0, '')::numeric, nullif(it->'plans'->>1, '')::numeric, nullif(it->'plans'->>2, '')::numeric];
    exception when others then raise exception '%: achievement and plans must be numbers', v_code;
    end;
    v_acts := '[]'::jsonb;
    if jsonb_typeof(it->'acts') = 'array' then
      if jsonb_array_length(it->'acts') > 60 then raise exception '%: at most 60 activities', v_code; end if;
      i := 0;
      for a in select * from jsonb_array_elements(it->'acts') loop
        i := i + 1;
        if trim(coalesce(a->>'act', '')) = '' then raise exception '% row %: enter what was done', v_code, i; end if;
        if coalesce(a->>'evid', '') !~* '^https?://\S+' then raise exception '% row %: evidence link required (http:// or https://)', v_code, i; end if;
        if coalesce(a->>'adate', '') !~ '^(\d{4}-\d{2}-\d{2})?$' or coalesce(a->>'edate', '') !~ '^(\d{4}-\d{2}-\d{2})?$' then
          raise exception '% row %: dates must be like 2026-12-31', v_code, i;
        end if;
        if coalesce(a->>'adate', '') <> '' and coalesce(a->>'edate', '') <> '' and (a->>'edate') < (a->>'adate') then
          raise exception '% row %: end date is before the start date', v_code, i;
        end if;
        v_acts := v_acts || jsonb_build_array(jsonb_build_object(
          'adate', coalesce(a->>'adate', ''), 'edate', coalesce(a->>'edate', ''),
          'act', left(trim(a->>'act'), 2000), 'evid', left(trim(a->>'evid'), 1000)));
      end loop;
    end if;
    if v_ach is null and jsonb_array_length(v_acts) = 0 and v_p[1] is null and v_p[2] is null and v_p[3] is null then continue; end if;

    select t.target into v_tgt from public.kpi_targets t where t.enroll = v_me.enroll and t.code = d.code and t.month = p_month;
    insert into public.kpi_reports (enroll, code, month, emp_name, wing, kpi_name, uom, direction, target, achievement, weight,
                                    plan1, plan2, plan3, acts, submitted_by, submitted_at)
    values (v_me.enroll, d.code, p_month, d.emp_name, d.wing, d.name, d.uom, d.direction, v_tgt, v_ach, d.weight,
            v_p[1], v_p[2], v_p[3], v_acts, v_me.enroll, now())
    on conflict (enroll, code, month) do update set
      emp_name = excluded.emp_name, wing = excluded.wing, kpi_name = excluded.kpi_name, uom = excluded.uom, direction = excluded.direction,
      target = excluded.target, achievement = excluded.achievement, weight = excluded.weight,
      plan1 = excluded.plan1, plan2 = excluded.plan2, plan3 = excluded.plan3, acts = excluded.acts,
      submitted_by = excluded.submitted_by, submitted_at = now();
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing to save: fill in at least one KPI.'; end if;
  return n;
end $$;

-- Only the System Admin switches where KPI reports are kept.
create or replace function public.kpi_source_set(p_source text)
returns void
language plpgsql security definer set search_path = public, app as $$
begin
  if coalesce(app.my_role(), '') <> 'admin' or app.my_enroll() like 'guest:%' then
    raise exception 'Only the System Admin can change where KPI reports are kept';
  end if;
  if p_source not in ('sheet', 'mms') then raise exception 'Choose the Google Sheet or the MMS'; end if;
  update public.kpi_settings set source = p_source, updated_by = app.my_enroll(), updated_at = now() where id = 1;
end $$;

drop trigger if exists kpi_reports_audit on public.kpi_reports;
create trigger kpi_reports_audit after insert or update or delete on public.kpi_reports
  for each row execute function app.audit();

grant select on public.kpi_reports to authenticated;
revoke all on public.kpi_reports from anon;
revoke execute on function public.kpi_report_save(date, jsonb) from public, anon;
grant execute on function public.kpi_report_save(date, jsonb) to authenticated;
revoke execute on function public.kpi_source_set(text) from public, anon;
grant execute on function public.kpi_source_set(text) to authenticated;

-- Check: the table, the functions and the switch are in place
select 'kpi_reports rows' as item, count(*)::text as detail from public.kpi_reports
union all select 'source', source from public.kpi_settings where id = 1
union all select 'function ' || proname, 'ok' from pg_proc where proname in ('kpi_report_save', 'kpi_source_set', 'kpi_pct')
union all select 'KPIs with a form order', count(*)::text from public.kpi_defs where sort_order is not null
union all select 'score check: 45 of 50 at 20% weight', (select app.kpi_pct('Max', 50, 45) * 0.2)::text
union all select 'score check: lower is better, 4 against 5', (select least(app.kpi_pct('Min', 5, 4), 1))::text;
