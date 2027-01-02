-- =====================================================================
-- Session Tracker — logs MMS sign-in sessions for work-hour reports.
-- Run in Supabase → SQL Editor after schema.sql. Safe to re-run.
--
-- Who can do what:
--   • every signed-in employee: start, keep alive and end ONLY their own session
--   • every signed-in employee: see ONLY their own time (my_time, on the Control Tower)
--   • CBDO, Strategic Planning, System Admin: also the department's totals, without names
--   • System Admin only: the hours report (session_summary, session_daily)
--     and the raw session_log table
--   • anonymous visitors: nothing
--
-- How it counts:
--   • time        = minutes signed in, from the first to the last signal of each session
--   • login       = a sign-in more than 10 minutes after the last signal on that kind of device,
--                   so refreshing the page or opening a second tab is not a new login
--   • working day = 8 hours of time. To change it, edit app.work_day_hours() below and run the file again
--   • average week = time of the last 4 weeks / 4 (fewer weeks for somebody who started later)
-- =====================================================================

-- Each row is one continuous session (sign-in → sign-out / timeout).
create table if not exists public.session_log (
  id            bigint generated always as identity primary key,
  enroll        text not null references public.employees(enroll),
  email         text,                           -- the email used to sign in
  signed_in_at  timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),  -- updated by heartbeat
  signed_out_at timestamptz,                    -- null while the session is live
  duration_min  int generated always as (
    extract(epoch from (coalesce(signed_out_at, last_seen_at) - signed_in_at)) / 60
  ) stored,
  user_agent    text,                           -- browser/device info
  ip_hint       text,                           -- not collected (kept for compatibility)
  source        text not null default 'mms'     -- 'mms' = web app sign-in
    check (source in ('mms', 'device'))
);

create index if not exists idx_session_log_enroll on public.session_log (enroll, signed_in_at desc);
create index if not exists idx_session_log_date   on public.session_log (signed_in_at);

-- Auto-close stale sessions: no heartbeat for 10 minutes → ended at the last heartbeat.
-- Internal only (called from start_session_log); nobody can call it directly.
create or replace function public.close_stale_sessions()
returns int language plpgsql security definer set search_path = public, app as $$
declare cnt int;
begin
  update public.session_log
     set signed_out_at = last_seen_at
   where signed_out_at is null
     and last_seen_at < now() - interval '10 minutes';
  get diagnostics cnt = row_count;
  return cnt;
end $$;

-- Start a new session for the signed-in employee (called on sign-in).
-- Guests and unknown emails get no session (returns null).
create or replace function public.start_session_log(
  p_user_agent text default null,
  p_ip_hint    text default null          -- ignored: no IP is stored
) returns bigint language plpgsql security definer set search_path = public, app as $$
declare
  v_enroll text := app.my_enroll();
  v_email  text;
  v_id     bigint;
begin
  if v_enroll is null or v_enroll like 'guest:%' then return null; end if;
  select email into v_email from public.employees where enroll = v_enroll;
  if not found then return null; end if;

  -- close any dangling session of this person
  update public.session_log
     set signed_out_at = last_seen_at
   where enroll = v_enroll and signed_out_at is null;

  insert into public.session_log (enroll, email, user_agent)
  values (v_enroll, v_email, left(p_user_agent, 300))
  returning id into v_id;

  perform public.close_stale_sessions();
  return v_id;
end $$;

-- Heartbeat: keep the caller's OWN live session open. Returns the session to go on with:
-- the same one, the one of the person's other open tab, or 0 = none is live (the PC was asleep), start a new one.
drop function if exists public.session_heartbeat(bigint);
create function public.session_heartbeat(p_id bigint)
returns bigint language plpgsql security definer set search_path = public, app as $$
declare v_enroll text := app.my_enroll(); v_id bigint;
begin
  select id into v_id from public.session_log
   where enroll = v_enroll and signed_out_at is null and last_seen_at >= now() - interval '10 minutes'
   order by (id = p_id) desc, signed_in_at desc limit 1;
  if v_id is null then return 0; end if;
  update public.session_log set last_seen_at = now() where id = v_id;
  return v_id;
end $$;

-- End the caller's OWN session (sign-out or tab close).
create or replace function public.end_session_log(p_id bigint)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  update public.session_log
     set signed_out_at = now(), last_seen_at = now()
   where id = p_id and enroll = app.my_enroll() and signed_out_at is null;
end $$;

-- Hours that make one working day.
create or replace function app.work_day_hours() returns numeric language sql immutable as $$ select 8::numeric $$;

-- The sessions of a period with their minutes, device and "is this a new login?". Internal only.
create or replace function app.time_sessions(p_from date, p_to date, p_enroll text default null)
returns table (enroll text, day date, began timestamptz, ended timestamptz, minutes numeric, phone boolean, login boolean)
language sql stable set search_path = public, app as $$
  with s as (
    select l.enroll, l.signed_in_at as began, coalesce(l.signed_out_at, l.last_seen_at) as ended,
           coalesce(l.user_agent, '') ~* '(android|iphone|ipad|ipod|mobile)' as phone
      from public.session_log l
     where l.signed_in_at >= ((p_from - 1)::timestamp at time zone 'Asia/Dhaka')      -- one day more, to see if the first one is new
       and l.signed_in_at <  ((p_to + 1)::timestamp at time zone 'Asia/Dhaka')
       and (p_enroll is null or l.enroll = p_enroll)
  ), m as (
    select s.*, lag(s.ended) over (partition by s.enroll, s.phone order by s.began, s.ended) as before from s
  )
  select m.enroll, (m.began at time zone 'Asia/Dhaka')::date, m.began, m.ended,
         greatest(extract(epoch from (m.ended - m.began)) / 60, 0)::numeric, m.phone,
         m.before is null or m.began > m.before + interval '10 minutes'
    from m where m.began >= (p_from::timestamp at time zone 'Asia/Dhaka');
$$;

-- One line per active employee: the period's time and logins, and the average week at its end. Internal only.
create or replace function app.time_report(p_from date, p_to date, p_enroll text default null)
returns table (enroll text, minutes numeric, sessions bigint, pc_logins bigint, phone_logins bigint, days_in bigint,
               week_minutes numeric, first_seen timestamptz, last_seen timestamptz)
language sql stable set search_path = public, app as $$
  with d as (select least(p_to, (now() at time zone 'Asia/Dhaka')::date) as till),
  f as (select l.enroll, (min(l.signed_in_at) at time zone 'Asia/Dhaka')::date as day      -- first day of each person, read once for all
          from public.session_log l where p_enroll is null or l.enroll = p_enroll group by l.enroll),
  x as (select t.* from d, app.time_sessions(least(p_from, d.till - 27), p_to, p_enroll) t)
  select e.enroll,
         coalesce(sum(x.minutes) filter (where x.day >= p_from), 0),
         count(x.enroll) filter (where x.day >= p_from),
         count(*) filter (where x.day >= p_from and x.login and not x.phone),
         count(*) filter (where x.day >= p_from and x.login and x.phone),
         count(distinct x.day) filter (where x.day >= p_from),
         coalesce(sum(x.minutes) filter (where x.day between d.till - 27 and d.till), 0)
           / least(greatest((d.till - coalesce(f.day, d.till) + 1) / 7.0, 1), 4),
         min(x.began) filter (where x.day >= p_from),
         max(x.ended) filter (where x.day >= p_from)
    from public.employees e cross join d
    left join f on f.enroll = e.enroll
    left join x on x.enroll = e.enroll
   where e.active and (p_enroll is null or e.enroll = p_enroll)
   group by e.enroll, d.till, f.day;
$$;

-- Control Tower: the caller's own time this month; with p_team, for those who see every team, the department's totals.
create or replace function public.my_time(p_team boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public, app as $$
declare
  v_me text := app.my_enroll(); v_to date := (now() at time zone 'Asia/Dhaka')::date;
  v_from date := date_trunc('month', v_to)::date; v_own jsonb; v_team jsonb;
begin
  if v_me is null or v_me like 'guest:%' then return null; end if;
  select jsonb_build_object('minutes', round(r.minutes), 'week', round(r.week_minutes), 'pc', r.pc_logins, 'phone', r.phone_logins, 'days', r.days_in)
    into v_own from app.time_report(v_from, v_to, v_me) r;
  if p_team and app.sees_all() then
    select jsonb_build_object('minutes', round(coalesce(sum(r.minutes), 0)), 'week', round(coalesce(avg(r.week_minutes) filter (where r.week_minutes > 0), 0)),
                              'people', count(*) filter (where r.sessions > 0), 'of', count(*), 'pc', coalesce(sum(r.pc_logins), 0))
      into v_team from app.time_report(v_from, v_to) r;
  end if;
  return jsonb_build_object('day_hours', app.work_day_hours(), 'own', v_own, 'team', v_team);
end $$;

-- Admin report: time per active employee for a date range (Bangladesh dates).
drop function if exists public.session_summary(date, date);
create function public.session_summary(
  p_from date,
  p_to   date
) returns table (
  enroll        text,
  name          text,
  function_key  text,
  total_minutes numeric,
  session_count bigint,
  first_seen    timestamptz,
  last_seen     timestamptz,
  pc_logins     bigint,
  phone_logins  bigint,
  days_in       bigint,
  week_minutes  numeric,
  day_hours     numeric
) language plpgsql stable security definer set search_path = public, app as $$
begin
  if coalesce(app.my_role(), '') <> 'admin' then
    raise exception 'Only the System Admin can see time tracking reports.' using errcode = '42501';
  end if;
  return query
  select e.enroll, e.name, e.function_key, r.minutes, r.sessions, r.first_seen, r.last_seen,
         r.pc_logins, r.phone_logins, r.days_in, r.week_minutes, app.work_day_hours()
    from app.time_report(p_from, p_to) r join public.employees e on e.enroll = r.enroll
   order by r.minutes desc, e.name;
end $$;

-- Admin report: day-by-day time for one employee (Bangladesh dates).
drop function if exists public.session_daily(text, date, date);
create function public.session_daily(
  p_enroll text,
  p_from   date,
  p_to     date
) returns table (
  day           date,
  total_minutes numeric,
  sessions      bigint,
  first_in      timestamptz,
  last_out      timestamptz,
  pc_logins     bigint,
  phone_logins  bigint
) language plpgsql stable security definer set search_path = public, app as $$
begin
  if coalesce(app.my_role(), '') <> 'admin' then
    raise exception 'Only the System Admin can see time tracking reports.' using errcode = '42501';
  end if;
  return query
  select t.day, sum(t.minutes), count(*), min(t.began), max(t.ended),
         count(*) filter (where t.login and not t.phone), count(*) filter (where t.login and t.phone)
    from app.time_sessions(p_from, p_to, p_enroll) t
   group by t.day order by t.day;
end $$;

-- ---- who may call what ----
revoke all on function public.close_stale_sessions()                from public, anon, authenticated;
revoke all on function app.time_sessions(date, date, text)          from public, anon, authenticated;
revoke all on function app.time_report(date, date, text)            from public, anon, authenticated;
revoke all on function public.my_time(boolean)                      from public, anon;
revoke all on function public.start_session_log(text, text)         from public, anon;
revoke all on function public.session_heartbeat(bigint)             from public, anon;
revoke all on function public.end_session_log(bigint)               from public, anon;
revoke all on function public.session_summary(date, date)           from public, anon;
revoke all on function public.session_daily(text, date, date)       from public, anon;
grant execute on function public.start_session_log(text, text)      to authenticated;
grant execute on function public.session_heartbeat(bigint)          to authenticated;
grant execute on function public.end_session_log(bigint)            to authenticated;
grant execute on function public.my_time(boolean)                   to authenticated;   -- own time only; the department's totals are checked inside
grant execute on function public.session_summary(date, date)        to authenticated;   -- admin check is inside
grant execute on function public.session_daily(text, date, date)    to authenticated;   -- admin check is inside

-- ---- row rules on the raw table ----
alter table public.session_log enable row level security;
revoke all on public.session_log from anon;
revoke insert, update, delete, truncate on public.session_log from authenticated;
grant select on public.session_log to authenticated;     -- the row rule below lets only the admin see rows

drop policy if exists session_log_admin             on public.session_log;
drop policy if exists session_log_no_direct_write   on public.session_log;
drop policy if exists session_log_no_direct_update  on public.session_log;
create policy session_log_admin on public.session_log
  for select to authenticated using (app.my_role() = 'admin');
-- No insert/update/delete rules: rows are written only by the functions above.

-- This line should say: Time Tracker is ready
select 'Time Tracker is ready: ' || count(*) || ' sign-in records, ' || app.work_day_hours() || ' hours = 1 working day' as result from public.session_log;
