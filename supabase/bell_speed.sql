-- Faster bell lists (safe to run twice). Run after kpi_approval_rules.sql, kpi_revision_rules.sql and showcause_chat.sql;
-- run it again after any of them.
-- Before: every waiting line looked up the signed-in person again, several times. With hundreds of KPI lines waiting,
-- one call took over a second, and every open page calls it. Now the person is looked up once per call.
-- Who can see and decide what is unchanged.

create or replace function public.kpi_queue() returns setof public.kpi_approvals
language sql stable security definer set search_path = public, app as $$
  with me as materialized (select m.enroll, m.role, m.function_key from app.me() m where m.enroll not like 'guest:%'),
  covers as materialized (select d.approver_enroll from public.kpi_delegations d join me on d.delegate_enroll = me.enroll
                           where (now() at time zone 'Asia/Dhaka')::date between d.starts_on and d.ends_on)
  select a.* from public.kpi_approvals a, me
  where a.status = 'submitted' and a.enroll <> me.enroll
    and (me.role = 'admin'
         or (a.approver_enroll is null and me.function_key = 'sp')
         or a.approver_enroll = me.enroll
         or a.approver_enroll in (select c.approver_enroll from covers c))
  order by a.due_at nulls last, a.submitted_at
  limit 500
$$;

create or replace function public.kpi_revision_watch() returns setof public.kpi_approvals
language sql stable security definer set search_path = public, app as $$
  with me as materialized (select m.enroll, m.role, m.function_key from app.me() m)
  select a.* from public.kpi_approvals a, me
  where a.status = 'revision' and a.revision_due_at < now() and a.enroll <> me.enroll
    and (a.approver_enroll = me.enroll
         or a.revision_escalated_to = me.enroll
         or (a.revision_escalated_to is null and a.revision_escalated_at is not null and me.function_key = 'sp')
         or me.role = 'admin')
  order by a.revision_due_at
  limit 500
$$;

create or replace function public.showcause_list() returns jsonb
language sql stable security definer set search_path = public, app as $$
  with recursive me as materialized (select m.enroll, m.role, m.function_key from app.me() m where m.enroll not like 'guest:%'),
  -- everyone who reports to me, directly or through others
  team(enroll) as (
    select e.enroll from public.employees e join me on e.supervisor_enroll = me.enroll
    union
    select e.enroll from team t join public.employees e on e.supervisor_enroll = t.enroll
  )
  select jsonb_build_object(
    'any', app.showcause_any(),
    'now', now(),
    'seen', (select seen_at from public.showcause_seen where enroll = me.enroll),
    'notices', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'reason', s.reason, 'category', s.category, 'team', s.team,
         'due_at', s.due_at, 'by', s.created_by, 'at', s.created_at,
         'to', (select jsonb_agg(c.enroll order by c.enroll) from public.showcause_cases c where c.showcause_id = s.id and c.status <> 'withdrawn')) order by s.id desc)
       from public.showcauses s where s.created_at > now() - interval '60 days'
        and exists (select 1 from public.showcause_cases c where c.showcause_id = s.id and c.status <> 'withdrawn')), '[]'),
    'cases', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('reason', s.reason, 'category', s.category, 'details', s.details,
         'team', s.team, 'due_at', s.due_at, 'by', s.created_by, 'at', s.created_at,
         'month', to_char(s.created_at at time zone 'Asia/Dhaka', 'YYYY-MM'),
         'mark', app.showcause_marked(c.status, c.replied_at, s.due_at)) order by s.id desc, c.id)
       from public.showcause_cases c join public.showcauses s on s.id = c.showcause_id
      where s.created_at > now() - interval '15 months'
        and (me.role = 'admin' or me.function_key in ('sp', 'cbdo') or c.enroll = me.enroll or s.created_by = me.enroll
             or c.enroll in (select t.enroll from team t))), '[]'))
  from me
$$;

revoke execute on function public.kpi_queue(), public.kpi_revision_watch(), public.showcause_list() from public, anon;
grant execute on function public.kpi_queue(), public.kpi_revision_watch(), public.showcause_list() to authenticated;
notify pgrst, 'reload schema';

-- Check: three rows.
select proname as "Faster now" from pg_proc where pronamespace = 'public'::regnamespace
 and proname in ('kpi_queue', 'kpi_revision_watch', 'showcause_list') order by 1;
