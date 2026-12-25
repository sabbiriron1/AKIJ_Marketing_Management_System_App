-- ---------------------------------------------------------------------------
-- KPI data is hidden from guests.
--
-- A company email address that is not on the team list signs in as a read-only
-- guest (enroll 'guest:<email>', role 'leadership'). Because 'leadership' sees
-- everything, a guest could read every KPI report, target, approval and
-- rating. The role test of 25 December 2026 showed this.
--
-- After this file a guest reads none of them. People who ARE on the team list
-- with oversight, leadership or admin access still read everything, as before.
-- The other screens of the MMS are not changed.
--
-- Run after kpi_read_speed.sql, kpi_reports.sql, kpi_approval_rules.sql and
-- kpi_revenue.sql. Safe to run again.
-- ---------------------------------------------------------------------------

-- On the team list (not a guest)?
create or replace function app.on_team_list() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_enroll() not like 'guest:%', false)
$$;

-- Sees everyone's KPI data: oversight, leadership or admin, and on the team list.
create or replace function app.kpi_sees_all() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.sees_all() and app.on_team_list(), false)
$$;

revoke execute on function app.on_team_list() from public, anon;
revoke execute on function app.kpi_sees_all() from public, anon;
grant execute on function app.on_team_list() to authenticated;
grant execute on function app.kpi_sees_all() to authenticated;

drop policy if exists kpirep_read on public.kpi_reports;
create policy kpirep_read on public.kpi_reports for select to authenticated using (
  enroll = (select app.my_enroll()) or (select app.kpi_sees_all())
  or enroll in (select app.my_report_enrolls()));

drop policy if exists kpidef_read on public.kpi_defs;
create policy kpidef_read on public.kpi_defs for select to authenticated using (
  enroll = (select app.my_enroll()) or (select app.kpi_sees_all())
  or enroll in (select app.my_report_enrolls()));

drop policy if exists kpitgt_read on public.kpi_targets;
create policy kpitgt_read on public.kpi_targets for select to authenticated using (
  enroll = (select app.my_enroll()) or (select app.kpi_sees_all())
  or enroll in (select app.my_report_enrolls()));

drop policy if exists kpia_read on public.kpi_approvals;
create policy kpia_read on public.kpi_approvals for select to authenticated using (
  enroll = (select app.my_enroll()) or approver_enroll = (select app.my_enroll())
  or (approver_enroll is null and (select app.my_fn()) = 'sp')
  or (select app.kpi_sees_all()));

drop policy if exists kpias_read on public.kpi_assessments;
create policy kpias_read on public.kpi_assessments for select to authenticated using (
  enroll = (select app.my_enroll()) or rated_by = (select app.my_enroll())
  or (select app.kpi_sees_all())
  or enroll in (select app.my_report_enrolls()));

drop policy if exists kpid_read on public.kpi_delegations;
create policy kpid_read on public.kpi_delegations for select to authenticated using (
  approver_enroll = (select app.my_enroll()) or delegate_enroll = (select app.my_enroll())
  or (select app.kpi_sees_all()));

-- Who types, pairs or reviews each SBU's revenue, and which SBUs a person adds up: team list only.
drop policy if exists kpirev_roles_read on public.kpi_revenue_roles;
create policy kpirev_roles_read on public.kpi_revenue_roles for select to authenticated using ((select app.on_team_list()));

drop policy if exists kpirev_map_read on public.kpi_revenue_map;
create policy kpirev_map_read on public.kpi_revenue_map for select to authenticated using ((select app.on_team_list()));

-- Check: the eight read rules and the two helper functions
select 'read rule ' || tablename || '.' || policyname as item,
       case when qual like '%kpi_sees_all%' or qual like '%on_team_list%' then 'hidden from guests' else 'NOT changed' end as detail
  from pg_policies
 where schemaname = 'public' and policyname in ('kpirep_read', 'kpidef_read', 'kpitgt_read', 'kpia_read', 'kpias_read', 'kpid_read', 'kpirev_roles_read', 'kpirev_map_read')
union all select 'function ' || proname, 'ok' from pg_proc where proname in ('on_team_list', 'kpi_sees_all')
order by 1;
