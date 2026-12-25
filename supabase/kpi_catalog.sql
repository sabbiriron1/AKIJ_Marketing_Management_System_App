-- ---------------------------------------------------------------------------
-- KPI catalog: every person's KPIs and their monthly targets, moved from the
-- Google Sheet's "KPI List" tab into the MMS.
--
--   kpi_defs     one row per person and KPI: name, weight, unit, direction and
--                the text shown on the report form.
--   kpi_targets  one row per person, KPI and month.
--
-- Numbers are kept as the sheet keeps them: a weight of 10% is 0.1, and a
-- target on a % KPI is a fraction (10% = 0.1).
--
-- Step 1 of the move: the tables and the import only. The report form still
-- reads the sheet until step 2. Run after kpi_settings.sql. Safe to run more
-- than once. The rows come from a separate import file built from the sheet.
-- Then run kpi_read_speed.sql, which replaces the read rules below with faster ones.
-- ---------------------------------------------------------------------------

create table if not exists public.kpi_defs (
  id                uuid primary key default gen_random_uuid(),
  enroll            text not null,
  emp_name          text not null default '',
  wing              text not null default '',
  code              text not null,
  name              text not null,
  frequency         text not null default 'Monthly',
  weight            numeric(8,6) check (weight is null or (weight >= 0 and weight <= 1)),
  uom               text not null default '',
  direction         text not null default 'Max' check (direction in ('Max','Min')),
  target_def        text not null default '',
  description       text not null default '',
  how_measured      text not null default '',
  evidence_required text not null default '',
  bsc_perspective   text not null default '',
  kpi_charter       text not null default '',
  kpi_driver        text not null default '',
  is_revenue        boolean generated always as (code ~* '-F01$' and name ~* 'revenue') stored,
  active            boolean not null default true,
  source            text not null default 'sheet',
  updated_by        text,
  updated_at        timestamptz not null default now(),
  unique (enroll, code)
);
create index if not exists kpi_defs_enroll on public.kpi_defs (enroll);

create table if not exists public.kpi_targets (
  enroll      text not null,
  code        text not null,
  month       date not null check (month = date_trunc('month', month)::date),
  target      numeric,
  target_note text,          -- the sheet's text when the target is not a number
  updated_at  timestamptz not null default now(),
  primary key (enroll, code, month),
  foreign key (enroll, code) references public.kpi_defs (enroll, code) on update cascade on delete cascade
);

-- Reading: your own KPIs, your direct reports' KPIs, and everything for people who see all.
-- Writing: nobody from the app yet. The admin screens move here in step 4.
alter table public.kpi_defs    enable row level security;
alter table public.kpi_targets enable row level security;

drop policy if exists kpidef_read on public.kpi_defs;
create policy kpidef_read on public.kpi_defs for select to authenticated
  using (enroll = (select app.my_enroll()) or (select app.sees_all()) or app.is_supervisor_of(enroll));   -- replaced by kpi_read_speed.sql

drop policy if exists kpitgt_read on public.kpi_targets;
create policy kpitgt_read on public.kpi_targets for select to authenticated
  using (enroll = (select app.my_enroll()) or (select app.sees_all()) or app.is_supervisor_of(enroll));   -- replaced by kpi_read_speed.sql

drop trigger if exists kpi_defs_audit on public.kpi_defs;
create trigger kpi_defs_audit after insert or update or delete on public.kpi_defs
  for each row execute function app.audit();
drop trigger if exists kpi_targets_audit on public.kpi_targets;
create trigger kpi_targets_audit after insert or update or delete on public.kpi_targets
  for each row execute function app.audit();

grant select on public.kpi_defs, public.kpi_targets to authenticated;
revoke all on public.kpi_defs, public.kpi_targets from anon;

-- Check: the tables and policies are in place (row counts are 0 until the import file is run)
select 'kpi_defs rows' as item, count(*)::text as detail from public.kpi_defs
union all
select 'kpi_targets rows', count(*)::text from public.kpi_targets
union all
select 'policy ' || policyname, 'ok' from pg_policies where policyname in ('kpidef_read', 'kpitgt_read');
