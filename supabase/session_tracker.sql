-- =====================================================================
-- Session Tracker — logs MMS sign-in sessions for work-hour reports.
-- Run once in Supabase → SQL Editor after schema.sql.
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
  ip_hint       text,                           -- first two octets only (privacy)
  source        text not null default 'mms'     -- 'mms' = web app sign-in
    check (source in ('mms', 'device'))
);

-- Index for fast per-employee and date-range lookups
create index if not exists idx_session_log_enroll   on public.session_log (enroll, signed_in_at desc);
create index if not exists idx_session_log_date     on public.session_log (signed_in_at);

-- Auto-close stale sessions: if last_seen > 10 minutes ago and not closed, mark as ended.
-- Called periodically by the client-side sweeper or a cron edge function.
create or replace function public.close_stale_sessions()
returns int language plpgsql security definer as $$
declare cnt int;
begin
  update public.session_log
     set signed_out_at = last_seen_at
   where signed_out_at is null
     and last_seen_at < now() - interval '10 minutes';
  get diagnostics cnt = row_count;
  return cnt;
end;
$$;

-- Start a new session (called on sign-in).
create or replace function public.start_session_log(
  p_user_agent text default null,
  p_ip_hint    text default null
) returns bigint language plpgsql security definer as $$
declare
  v_enroll text;
  v_email  text;
  v_id     bigint;
begin
  select enroll, email into v_enroll, v_email
    from public.employees
   where email = lower((select auth.jwt() ->> 'email'))
      or alt_email = lower((select auth.jwt() ->> 'email'));
  if v_enroll is null then return null; end if;

  -- Close any dangling sessions for this person
  update public.session_log
     set signed_out_at = last_seen_at
   where enroll = v_enroll and signed_out_at is null;

  insert into public.session_log (enroll, email, user_agent, ip_hint)
  values (v_enroll, v_email, p_user_agent, p_ip_hint)
  returning id into v_id;

  -- also sweep old stale sessions
  perform public.close_stale_sessions();

  return v_id;
end;
$$;

-- Heartbeat: update last_seen_at for a live session.
create or replace function public.session_heartbeat(p_id bigint)
returns void language plpgsql security definer as $$
begin
  update public.session_log
     set last_seen_at = now()
   where id = p_id and signed_out_at is null;
end;
$$;

-- End a session (called on sign-out or tab close).
create or replace function public.end_session_log(p_id bigint)
returns void language plpgsql security definer as $$
begin
  update public.session_log
     set signed_out_at = now(), last_seen_at = now()
   where id = p_id and signed_out_at is null;
end;
$$;

-- Admin summary: total hours per employee for a date range.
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
) language sql security definer as $$
  select
    e.enroll,
    e.name,
    e.function_key,
    coalesce(sum(
      extract(epoch from (coalesce(s.signed_out_at, s.last_seen_at) - s.signed_in_at)) / 60
    ), 0) as total_minutes,
    count(s.id)   as session_count,
    min(s.signed_in_at) as first_seen,
    max(coalesce(s.signed_out_at, s.last_seen_at)) as last_seen
  from public.employees e
  left join public.session_log s
    on s.enroll = e.enroll
   and s.signed_in_at >= p_from::timestamptz
   and s.signed_in_at <  (p_to + 1)::timestamptz
  where e.active = true
  group by e.enroll, e.name, e.function_key
  order by total_minutes desc;
$$;

-- Daily breakdown for one employee.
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
) language sql security definer as $$
  select
    (s.signed_in_at at time zone 'Asia/Dhaka')::date as day,
    sum(extract(epoch from (coalesce(s.signed_out_at, s.last_seen_at) - s.signed_in_at)) / 60),
    count(*),
    min(s.signed_in_at),
    max(coalesce(s.signed_out_at, s.last_seen_at))
  from public.session_log s
  where s.enroll = p_enroll
    and s.signed_in_at >= p_from::timestamptz
    and s.signed_in_at <  (p_to + 1)::timestamptz
  group by 1 order by 1;
$$;

-- ---- Row Level Security ----
alter table public.session_log enable row level security;

-- Employees cannot see the session_log at all (the functions run as security definer).
-- Only admins can query the raw table.
create policy session_log_admin on public.session_log
  for select using (
    exists (
      select 1 from public.employees e
       where (e.email = lower(auth.jwt() ->> 'email')
           or e.alt_email = lower(auth.jwt() ->> 'email'))
         and e.role = 'admin'
    )
  );

-- Nobody inserts/updates directly — only through the security-definer functions.
create policy session_log_no_direct_write on public.session_log
  for insert with check (false);
create policy session_log_no_direct_update on public.session_log
  for update using (false);
