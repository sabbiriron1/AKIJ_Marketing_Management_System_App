-- ---------------------------------------------------------------------------
-- Movement: a person asks to be away from the office on duty, as an Official
-- Tour or Out Station Duty, from a start date and time to an end date and
-- time, with the location and reason. Like leave, it goes to their recorded
-- supervisor (or, with none on file, to the System Admin), who approves or
-- rejects it. Approved movement is marked on the person's calendar; unlike
-- leave it is working time, so it is still counted in the People Scorecard.
-- All changes go through the functions below. Safe to run more than once.
-- ---------------------------------------------------------------------------
create table if not exists public.movement_requests (
  id              text primary key default gen_random_uuid()::text,
  enroll          text not null references public.employees(enroll) on delete cascade,
  approver_enroll text references public.employees(enroll) on delete set null,  -- null = System Admin
  kind            text not null check (kind in ('official_tour','out_station')),
  from_date       date not null,
  to_date         date not null,
  start_time      time not null,
  end_time        time not null,
  location        text not null,
  reason          text not null,
  status          text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decided_by      text,
  decided_at      timestamptz,
  decision_note   text,
  owner_seen_at   timestamptz,
  created_at      timestamptz not null default now(),
  check (to_date >= from_date),
  check ((to_date + end_time) > (from_date + start_time))
);
create index if not exists movement_requests_enroll on public.movement_requests (enroll);
create index if not exists movement_requests_approver on public.movement_requests (approver_enroll);
alter table public.movement_requests enable row level security;

drop policy if exists mv_read on public.movement_requests;
create policy mv_read on public.movement_requests for select to authenticated using (
  enroll = app.my_enroll() or approver_enroll = app.my_enroll() or app.my_role() = 'admin'
  or app.is_supervisor_of(enroll)
  or (status = 'approved' and (app.can_see_perf(enroll) or app.my_fn() = 'sp')));

create or replace function public.movement_request(p_kind text, p_from date, p_to date, p_start time, p_end time,
                                                   p_location text, p_reason text)
returns public.movement_requests
language plpgsql security definer set search_path = public, app as $$
declare v_me public.employees := app.me(); v_today date := (now() at time zone 'Asia/Dhaka')::date;
        v_appr text; r public.movement_requests;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can ask for movement'; end if;
  if p_kind not in ('official_tour','out_station') then raise exception 'Choose Official Tour or Out Station Duty'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a valid date range'; end if;
  if p_start is null or p_end is null or (p_to + p_end) <= (p_from + p_start) then raise exception 'The end time must be after the start time'; end if;
  if nullif(trim(coalesce(p_location, '')), '') is null then raise exception 'Write the location'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Write the reason'; end if;
  if p_from < v_today - 7 then raise exception 'Movement can start at most 7 days back'; end if;
  if p_to - p_from > 60 then raise exception 'One request can cover at most 60 days'; end if;
  if exists (select 1 from public.movement_requests m where m.enroll = v_me.enroll and m.status in ('pending','approved')
             and (m.from_date + m.start_time) < (p_to + p_end) and (m.to_date + m.end_time) > (p_from + p_start)) then
    raise exception 'You already have movement asked for or approved at this time';
  end if;
  if exists (select 1 from public.leave_requests l where l.enroll = v_me.enroll and l.status in ('pending','approved')
             and l.from_date <= p_to and l.to_date >= p_from) then
    raise exception 'You have leave asked for or approved on some of these days';
  end if;
  select s.enroll into v_appr from public.employees s
   where s.active and s.enroll <> v_me.enroll and app.norm_name(v_me.supervisor) <> ''
     and app.norm_name(s.name) = app.norm_name(v_me.supervisor)
   limit 1;
  insert into public.movement_requests(enroll, approver_enroll, kind, from_date, to_date, start_time, end_time, location, reason)
  values (v_me.enroll, v_appr, p_kind, p_from, p_to, p_start, p_end, trim(p_location), trim(p_reason))
  returning * into r;
  return r;
end $$;

-- The approver (or the System Admin) approves or rejects pending requests.
create or replace function public.movement_decide(p_ids text[], p_decision text, p_note text default null)
returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  if p_decision not in ('approved','rejected') then raise exception 'Unknown decision'; end if;
  update public.movement_requests m
     set status = p_decision, decided_by = app.my_enroll(), decided_at = now(),
         decision_note = nullif(trim(coalesce(p_note, '')), ''), owner_seen_at = null
   where m.id = any(p_ids) and m.status = 'pending' and m.enroll <> app.my_enroll()
     and (m.approver_enroll = app.my_enroll() or app.my_role() = 'admin');
  get diagnostics n = row_count;
  return n;
end $$;

-- The person withdraws a request that is still pending, or approved movement that has not started.
create or replace function public.movement_cancel(p_id text) returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  update public.movement_requests set status = 'cancelled', decided_at = now()
   where id = p_id and enroll = app.my_enroll()
     and (status = 'pending' or (status = 'approved' and (from_date + start_time) > (now() at time zone 'Asia/Dhaka')));
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.movement_mark_seen(p_ids text[]) returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  update public.movement_requests set owner_seen_at = now()
   where id = any(p_ids) and enroll = app.my_enroll() and owner_seen_at is null and status in ('approved','rejected');
  get diagnostics n = row_count;
  return n;
end $$;

drop trigger if exists movement_requests_audit on public.movement_requests;
create trigger movement_requests_audit after insert or update or delete on public.movement_requests
  for each row execute function app.audit();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'movement_requests') then
    alter publication supabase_realtime add table public.movement_requests;
  end if;
end $$;

grant select on public.movement_requests to authenticated;
revoke all on public.movement_requests from anon;
revoke execute on function public.movement_request(text, date, date, time, time, text, text) from public, anon;
revoke execute on function public.movement_decide(text[], text, text) from public, anon;
revoke execute on function public.movement_cancel(text) from public, anon;
revoke execute on function public.movement_mark_seen(text[]) from public, anon;
grant execute on function public.movement_request(text, date, date, time, time, text, text) to authenticated;
grant execute on function public.movement_decide(text[], text, text) to authenticated;
grant execute on function public.movement_cancel(text) to authenticated;
grant execute on function public.movement_mark_seen(text[]) to authenticated;

-- check: the table, its read rule and the four functions are in place
select 'movement_requests' as item, count(*)::text as detail from public.movement_requests
union all
select 'function ' || p.proname, 'ok' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('movement_request','movement_decide','movement_cancel','movement_mark_seen');
