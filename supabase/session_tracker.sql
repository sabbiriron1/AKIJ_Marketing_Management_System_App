-- =====================================================================
-- Session Tracker — logs MMS sign-in sessions for work-hour reports.
-- Run in Supabase → SQL Editor after schema.sql. Safe to re-run.
--
-- Who can do what:
--   • every signed-in employee: start, keep alive and end ONLY their own session
--   • System Admin only: the hours report (session_summary, session_daily)
--     and the raw session_log table
--   • anonymous visitors: nothing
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

-- Heartbeat: keep the caller's OWN live session open.
create or replace function public.session_heartbeat(p_id bigint)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  update public.session_log
     set last_seen_at = now()
   where id = p_id and enroll = app.my_enroll() and signed_out_at is null;
end $$;

-- End the caller's OWN session (sign-out or tab close).
create or replace function public.end_session_log(p_id bigint)
returns void language plpgsql security definer set search_path = public, app as $$
begin
  update public.session_log
     set signed_out_at = now(), last_seen_at = now()
   where id = p_id and enroll = app.my_enroll() and signed_out_at is null;
end $$;

-- Admin report: total time per active employee for a date range (Bangladesh dates).
create or replace function public.session_summary(
  p_from date,
  p_to   date
) returns table (
  enroll        text,
  name          text,
  function_key  text,
  total_minutes numeric,
  session_count bigint,
  first_seen    timestamptz,
  last_seen     timestamptz
) language plpgsql stable security definer set search_path = public, app as $$
begin
  if coalesce(app.my_role(), '') <> 'admin' then
    raise exception 'Only the System Admin can see time tracking reports.' using errcode = '42501';
  end if;
  return query
  select
    e.enroll,
    e.name,
    e.function_key,
    coalesce(sum(
      extract(epoch from (coalesce(s.signed_out_at, s.last_seen_at) - s.signed_in_at)) / 60
    ), 0)::numeric,
    count(s.id),
    min(s.signed_in_at),
    max(coalesce(s.signed_out_at, s.last_seen_at))
  from public.employees e
  left join public.session_log s
    on s.enroll = e.enroll
   and s.signed_in_at >= (p_from::timestamp at time zone 'Asia/Dhaka')
   and s.signed_in_at <  ((p_to + 1)::timestamp at time zone 'Asia/Dhaka')
  where e.active = true
  group by e.enroll, e.name, e.function_key
  order by 4 desc;
end $$;

-- Admin report: day-by-day time for one employee (Bangladesh dates).
create or replace function public.session_daily(
  p_enroll text,
  p_from   date,
  p_to     date
) returns table (
  day           date,
  total_minutes numeric,
  sessions      bigint,
  first_in      timestamptz,
  last_out      timestamptz
) language plpgsql stable security definer set search_path = public, app as $$
begin
  if coalesce(app.my_role(), '') <> 'admin' then
    raise exception 'Only the System Admin can see time tracking reports.' using errcode = '42501';
  end if;
  return query
  select
    (s.signed_in_at at time zone 'Asia/Dhaka')::date,
    sum(extract(epoch from (coalesce(s.signed_out_at, s.last_seen_at) - s.signed_in_at)) / 60)::numeric,
    count(*),
    min(s.signed_in_at),
    max(coalesce(s.signed_out_at, s.last_seen_at))
  from public.session_log s
  where s.enroll = p_enroll
    and s.signed_in_at >= (p_from::timestamp at time zone 'Asia/Dhaka')
    and s.signed_in_at <  ((p_to + 1)::timestamp at time zone 'Asia/Dhaka')
  group by 1 order by 1;
end $$;

-- ---- who may call what ----
revoke all on function public.close_stale_sessions()                from public, anon, authenticated;
revoke all on function public.start_session_log(text, text)         from public, anon;
revoke all on function public.session_heartbeat(bigint)             from public, anon;
revoke all on function public.end_session_log(bigint)               from public, anon;
revoke all on function public.session_summary(date, date)           from public, anon;
revoke all on function public.session_daily(text, date, date)       from public, anon;
grant execute on function public.start_session_log(text, text)      to authenticated;
grant execute on function public.session_heartbeat(bigint)          to authenticated;
grant execute on function public.end_session_log(bigint)            to authenticated;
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
