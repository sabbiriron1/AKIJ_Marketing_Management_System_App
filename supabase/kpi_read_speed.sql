-- ---------------------------------------------------------------------------
-- Faster read rules for the KPI tables.
--
-- The first read rules asked "who is signed in?" and "is this their direct
-- report?" again for every row, so reading 1,380 targets ran out of time.
-- These rules ask once per request and reuse the answer. Who can read what
-- does not change.
--
-- Run after kpi_catalog.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------

-- The signed-in person's direct reports (matched by supervisor name, as app.is_supervisor_of does).
create or replace function app.my_report_enrolls() returns setof text
language sql stable security definer set search_path = public, app as $$
  select t.enroll from public.employees t
   where t.active
     and coalesce(app.my_enroll(), 'guest:') not like 'guest:%'
     and app.norm_name(t.supervisor) <> ''
     and app.norm_name(t.supervisor) = app.norm_name((app.me()).name)
$$;
revoke execute on function app.my_report_enrolls() from public, anon;
grant execute on function app.my_report_enrolls() to authenticated;

drop policy if exists kpidef_read on public.kpi_defs;
create policy kpidef_read on public.kpi_defs for select to authenticated using (
  enroll = (select app.my_enroll()) or (select app.sees_all())
  or enroll in (select app.my_report_enrolls()));

drop policy if exists kpitgt_read on public.kpi_targets;
create policy kpitgt_read on public.kpi_targets for select to authenticated using (
  enroll = (select app.my_enroll()) or (select app.sees_all())
  or enroll in (select app.my_report_enrolls()));

drop policy if exists kpia_read on public.kpi_approvals;
create policy kpia_read on public.kpi_approvals for select to authenticated using (
  enroll = (select app.my_enroll()) or approver_enroll = (select app.my_enroll())
  or (approver_enroll is null and (select app.my_fn()) = 'sp')
  or (select app.sees_all()));

drop policy if exists kpias_read on public.kpi_assessments;
create policy kpias_read on public.kpi_assessments for select to authenticated using (
  enroll = (select app.my_enroll()) or rated_by = (select app.my_enroll())
  or (select app.sees_all())
  or enroll in (select app.my_report_enrolls()));

-- Check: the four read rules are in place
select policyname as item, tablename as detail from pg_policies
 where policyname in ('kpidef_read', 'kpitgt_read', 'kpia_read', 'kpias_read') order by 1;
