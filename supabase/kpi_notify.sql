-- ---------------------------------------------------------------------------
-- KPI notices in the bell: live updates for KPI approvals. The bell reads the
-- kpi_approvals rows themselves (through row security), so no new table is
-- needed. This file only adds the table to Supabase Realtime, so the bell
-- updates as soon as a report is sent, decided, or passed on.
-- Run after kpi_revision_rules.sql. Safe to run more than once.
--
-- Email is not part of this file: it needs a sending service and its keys.
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'kpi_approvals') then
    alter publication supabase_realtime add table public.kpi_approvals;
  end if;
end $$;

-- Check: the table is sent by Realtime
select 'realtime kpi_approvals' as item,
       case when exists (select 1 from pg_publication_tables
                         where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'kpi_approvals')
            then 'ok' else 'not in publication (the page still works, but refreshes only when reopened)' end as detail;
