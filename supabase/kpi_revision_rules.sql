-- ---------------------------------------------------------------------------
-- KPI revision deadline: when the approver asks for a correction, the person
-- has 3 working days to send the KPI report again. Run after
-- kpi_approval_rules.sql. Safe to run more than once.
--
--   Deadline    revision_due_at = 3 working days after the revision was asked for.
--               It clears when the person sends the report again (status back to
--               submitted), or when the report is approved or locked.
--   Escalation  a revision still not answered at its deadline is noted once:
--               revision_escalated_to = the approver's supervisor (Strategic
--               Planning when there is none). The person still has to resubmit;
--               escalation only tells the people above them. Run by the same
--               hourly pg_cron job as the approval escalation.
--   Reminders   shown in the app: a banner on My KPIs, and a watch list on the
--               Team approvals tab. No email or bell notification yet.
-- ---------------------------------------------------------------------------

alter table public.kpi_approvals add column if not exists revision_due_at       timestamptz;
alter table public.kpi_approvals add column if not exists revision_escalated_at timestamptz;
alter table public.kpi_approvals add column if not exists revision_escalated_to text;

-- Existing revisions get a deadline from when they were asked for.
update public.kpi_approvals
   set revision_due_at = decided_at + interval '3 days'
 where status = 'revision' and revision_due_at is null and decided_at is not null;

-- The clock follows the status: it starts when a revision is asked for, and stops when the status leaves revision.
create or replace function app.kpi_revision_clock() returns trigger
language plpgsql set search_path = public, app as $$
begin
  if new.status = 'revision' then
    if tg_op = 'INSERT' or old.status is distinct from 'revision' then
      new.revision_due_at := app.add_working_days(now(), 3);
      new.revision_escalated_at := null;
      new.revision_escalated_to := null;
    end if;
  else
    new.revision_due_at := null;
    new.revision_escalated_at := null;
    new.revision_escalated_to := null;
  end if;
  return new;
end $$;

drop trigger if exists kpi_approvals_revision_clock on public.kpi_approvals;
create trigger kpi_approvals_revision_clock before insert or update of status on public.kpi_approvals
  for each row execute function app.kpi_revision_clock();

-- Hourly job (kpi_approval_rules.sql): approval escalation, plus revisions past their deadline.
create or replace function public.kpi_escalate_overdue() returns integer
language plpgsql security definer set search_path = public, app as $$
declare n1 integer := 0; n2 integer := 0;
begin
  -- 1. submitted reports past their decision deadline move up to the approver's supervisor, once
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
  get diagnostics n1 = row_count;

  -- 2. revisions not answered by their deadline are passed up to the approver's supervisor, once
  update public.kpi_approvals a
     set revision_escalated_at = now(),
         revision_escalated_to = (select s.enroll
              from public.employees e
              join public.employees s on app.norm_name(s.name) = app.norm_name(e.supervisor)
             where e.enroll = a.approver_enroll and s.active and s.enroll <> a.enroll
               and app.norm_name(e.supervisor) <> ''
             limit 1)
   where a.status = 'revision' and a.revision_due_at < now() and a.revision_escalated_at is null;
  get diagnostics n2 = row_count;

  return n1 + n2;
end $$;

-- Revisions past their deadline that this person should know about: their approver,
-- whoever they were passed up to, Strategic Planning (when no one above is on file), or admin.
create or replace function public.kpi_revision_watch() returns setof public.kpi_approvals
language sql stable security definer set search_path = public, app as $$
  select a.* from public.kpi_approvals a
  where a.status = 'revision' and a.revision_due_at < now() and a.enroll <> app.my_enroll()
    and (a.approver_enroll = app.my_enroll()
         or a.revision_escalated_to = app.my_enroll()
         or (a.revision_escalated_to is null and a.revision_escalated_at is not null and app.my_fn() = 'sp')
         or app.my_role() = 'admin')
  order by a.revision_due_at
  limit 500
$$;

grant execute on function public.kpi_revision_watch() to authenticated;
revoke execute on function public.kpi_revision_watch() from public, anon;
revoke execute on function public.kpi_escalate_overdue() from public, anon, authenticated;
revoke execute on function app.kpi_revision_clock() from public, anon, authenticated;

-- Check: the columns, the clock and the watch list are in place
select 'revision_due_at' as item, count(*)::text as detail from public.kpi_approvals where revision_due_at is not null
union all
select 'trigger ' || tgname, 'ok' from pg_trigger where tgname = 'kpi_approvals_revision_clock'
union all
select 'function kpi_revision_watch', 'ok' from pg_proc where proname = 'kpi_revision_watch';
