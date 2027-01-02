-- ===========================================================================
-- One MMS score: Effectiveness (50) + Efficiency (50), the supervisor's grace points, showcause points,
-- and the monthly top 10 / yearly top 20.
-- Run after showcause_marks.sql, report_deadlines.sql, kpi_from_mlr.sql and maya_learning.sql. Safe to run twice.
--
--   Score of a month = Effectiveness + Efficiency            (worked out by the app from the calendar, sign-offs and KPI reports)
--                    + grace points from the supervisor      (only up to 100, with a reason)
--                    + showcause points gained               (Strategic Planning, after the CBDO or a System Admin confirms)
--                    - 5 for each showcause with no satisfactory defence          never below 0 or above 100
--   A month closes the day after its KPI report closes. Its scores and ranks are then kept and never change.
--   Year = the sum of the closed months of the KPI year. A year needs at least 3 closed months to have winners.
-- Everyone sees the top names. Anyone else's place and score is given only to people who may see all scores.
-- ===========================================================================
begin;

create table if not exists public.score_months (
  month     date not null check (extract(day from month) = 1),
  enroll    text not null references public.employees(enroll) on delete cascade,
  eff       numeric(4,1) not null check (eff between 0 and 50),
  effi      numeric(4,1) not null check (effi between 0 and 50),
  base      numeric(4,1) not null check (base between 0 and 100),   -- effectiveness + efficiency, after the evidence limit
  saved_by  text,
  saved_at  timestamptz not null default now(),
  final     numeric(4,1),      -- set once, when the month closes
  rank      integer,
  primary key (month, enroll)
);
create table if not exists public.score_grace (
  id        text primary key default gen_random_uuid()::text,
  month     date not null check (extract(day from month) = 1),
  enroll    text not null references public.employees(enroll) on delete cascade,
  points    numeric(4,1) not null check (points between 0 and 100),
  reason    text not null check (char_length(reason) between 3 and 500),
  given_by  text not null,
  given_at  timestamptz not null default now(),
  unique (month, enroll)
);
create table if not exists public.showcause_gains (
  id         text primary key default gen_random_uuid()::text,
  case_id    bigint not null unique references public.showcause_cases(id) on delete cascade,
  ok         boolean not null,
  points     integer not null default 5,
  to_enrolls text[] not null default '{}',
  decided_by text not null,
  decided_at timestamptz not null default now()
);
-- nothing is read or written directly: only through the functions below
alter table public.score_months enable row level security;
alter table public.score_grace enable row level security;
alter table public.showcause_gains enable row level security;
revoke all on public.score_months, public.score_grace, public.showcause_gains from anon, authenticated;
drop trigger if exists score_grace_audit on public.score_grace;
create trigger score_grace_audit after insert or update or delete on public.score_grace for each row execute function app.audit();
drop trigger if exists showcause_gains_audit on public.showcause_gains;
create trigger showcause_gains_audit after insert or update or delete on public.showcause_gains for each row execute function app.audit();

-- MAYA's score advice is a new kind of alert
alter table public.maya_alerts      drop constraint if exists maya_alerts_kind_check;
alter table public.maya_alert_mutes drop constraint if exists maya_alert_mutes_kind_check;
alter table public.maya_alerts      add constraint maya_alerts_kind_check
  check (kind in ('brief', 'deadline', 'kpi', 'team', 'figures', 'learn', 'answered', 'score'));
alter table public.maya_alert_mutes add constraint maya_alert_mutes_kind_check
  check (kind in ('brief', 'deadline', 'kpi', 'team', 'figures', 'learn', 'answered', 'score'));

-- ---------------------------------------------------------------- helpers
create or replace function app.score_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Dhaka')::date $$;
-- the last day a month's score can change: the last day of its KPI report, with any extension
create or replace function app.score_last_day(p_month date) returns date
language sql stable security definer set search_path = public, app as $$
  select greatest(app.report_normal_due('kpi', p_month), (select d.due from public.report_deadlines d where d.kind = 'kpi' and d.month = p_month))
$$;
create or replace function app.score_closed(p_month date) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (select 1 from public.score_months s where s.month = p_month and s.final is not null)
$$;
-- people who may see every score; they are also the ones whose MMS works the scores out
create or replace function app.score_all() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.is_person() and (app.sees_all() or app.my_fn() in ('sp', 'cbdo')), false)
$$;
-- the points besides effectiveness and efficiency, for everyone, in one month
create or replace function app.score_extra(p_month date) returns table (enroll text, grace numeric, gain numeric, cut numeric)
language sql stable security definer set search_path = public, app as $$
  with c as (
    select c.id, c.enroll from public.showcause_cases c join public.showcauses s on s.id = c.showcause_id
     where date_trunc('month', s.created_at at time zone 'Asia/Dhaka')::date = p_month
       and app.showcause_marked(c.status, c.replied_at, s.due_at)),
  x as (
    select c.enroll, 0::numeric as grace, 0::numeric as gain, 5::numeric as cut from c
    union all select u.e, 0, g.points, 0 from c join public.showcause_gains g on g.case_id = c.id and g.ok cross join lateral unnest(g.to_enrolls) as u(e)
    union all select g.enroll, g.points, 0, 0 from public.score_grace g where g.month = p_month)
  select x.enroll, sum(x.grace), sum(x.gain), sum(x.cut) from x group by x.enroll
$$;
-- a month's table: place, name and points. Closed months give the kept result.
create or replace function app.score_table(p_month date)
returns table (enroll text, eff numeric, effi numeric, base numeric, grace numeric, gain numeric, cut numeric, total numeric, place integer)
language sql stable security definer set search_path = public, app as $$
  with t as (
    select s.enroll, s.eff, s.effi, s.base, coalesce(x.grace, 0) as grace, coalesce(x.gain, 0) as gain, coalesce(x.cut, 0) as cut, s.final, s.rank, e.name,
           coalesce(s.final, least(100, greatest(0, s.base + coalesce(x.grace, 0) + coalesce(x.gain, 0) - coalesce(x.cut, 0)))) as total
      from public.score_months s join public.employees e on e.enroll = s.enroll left join app.score_extra(p_month) x on x.enroll = s.enroll
     where s.month = p_month and (s.final is not null or (e.active and e.function_key is distinct from 'cbdo' and e.enroll not like 'guest:%')))
  select t.enroll, t.eff, t.effi, t.base, t.grace, t.gain, t.cut, t.total,
         coalesce(t.rank, row_number() over (order by t.total desc, t.base desc, t.eff desc, t.name, t.enroll)::int)
    from t
$$;
-- keep a month's result
create or replace function app.score_close(p_month date) returns void
language plpgsql security definer set search_path = public, app as $$
begin
  if app.score_closed(p_month) then return; end if;
  update public.score_months s set final = t.total, rank = t.place from app.score_table(p_month) t where s.month = p_month and s.enroll = t.enroll;
  delete from public.score_months where month = p_month and final is null;   -- left the team before the month closed
end $$;

-- ---------------------------------------------------------------- what the app needs to work out a month
-- KPI achievement, answering times, grace and showcause points, for the people the signed-in person may see.
create or replace function public.score_inputs(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_m date := date_trunc('month', p_month)::date; v_to date := (date_trunc('month', p_month) + interval '1 month')::date; v_past boolean; v_all boolean := app.score_all(); v_out jsonb;
begin
  if not app.is_person() then raise exception 'Only employees can see scores'; end if;
  v_past := app.score_today() > app.score_last_day(v_m) or app.score_closed(v_m);
  with ppl as materialized (
    select e.enroll, e.name from public.employees e where e.active and e.enroll not like 'guest:%'
       and (v_all or app.can_see_perf(e.enroll) or app.is_supervisor_of(e.enroll))),
  ln as (   -- one line for each KPI with a target or a report in the month
    select d.enroll, d.code, d.name, coalesce(r.weight, d.weight) as w, r.id is not null as sent, coalesce(r.weighted, 0) as won,
           coalesce(r.auto, false) or a.status in ('approved', 'locked')
             or (r.id is not null and not exists (select 1 from public.kpi_approvals z where z.enroll = d.enroll and z.month = v_m)) as ok, a.status
      from ppl join public.kpi_defs d on d.enroll = ppl.enroll and d.active
      left join public.kpi_targets t on t.enroll = d.enroll and t.code = d.code and t.month = v_m
      left join public.kpi_reports r on r.enroll = d.enroll and r.code = d.code and r.month = v_m
      left join public.kpi_approvals a on a.enroll = d.enroll and a.kpi_code = d.code and a.month = v_m
     where coalesce(r.weight, d.weight, 0) > 0 and (t.target is not null or r.id is not null)),
  kpi as (
    select ln.enroll, jsonb_build_object('w', sum(w), 'got', sum(case when sent and ok then least(won, w) else 0 end),
             'wait', sum(case when sent and not coalesce(ok, false) then least(won, w) else 0 end),
             'list', jsonb_agg(jsonb_build_object('code', code, 'name', name, 'w', w, 'won', least(won, w),
                       's', case when not sent then 'none' when coalesce(ok, false) then 'ok' when status = 'revision' then 'back' else 'wait' end) order by w desc, code)) as j
      from ln group by ln.enroll),
  -- answers that can still be in time: new task orders (2 days) and revisions asked (3 days)
  op as (
    select x.enroll, count(*) as n from (
      select t.to_enroll as enroll from public.task_orders t where t.received_at is null and t.created_at::date >= v_m and t.created_at::date < v_to and t.created_at > now() - interval '2 days'
      union all
      select s.owner_enroll from public.signoff_events s where s.kind = 'done' and s.decision = 'revision' and coalesce(s.occ_date, s.created_at::date) >= v_m
         and coalesce(s.occ_date, s.created_at::date) < v_to and s.decided_at > now() - interval '3 days'
         and not exists (select 1 from public.signoff_events n where n.prev_id = s.id)) x group by x.enroll)
  select jsonb_build_object('month', to_char(v_m, 'YYYY-MM'), 'past', v_past, 'last_day', app.score_last_day(v_m),
    'people', coalesce(jsonb_object_agg(ppl.enroll, jsonb_strip_nulls(jsonb_build_object('kpi', kpi.j, 'open', op.n,
       'grace', x.grace, 'gain', x.gain, 'cut', x.cut, 'why', g.reason, 'by', g.given_by))), '{}'))
    into v_out
    from ppl left join kpi on kpi.enroll = ppl.enroll left join op on op.enroll = ppl.enroll left join app.score_extra(v_m) x on x.enroll = ppl.enroll
    left join public.score_grace g on g.month = v_m and g.enroll = ppl.enroll;
  return v_out;
end $$;

-- The app saves what it worked out. p_rows: [{enroll, eff, effi, base}]. After the last day the month closes.
create or replace function public.score_save(p_month date, p_rows jsonb) returns integer
language plpgsql security definer set search_path = public, app as $$
declare v_m date := date_trunc('month', p_month)::date; n integer;
begin
  if not app.score_all() then raise exception 'Only people who see every score can save them'; end if;
  if v_m < app.kpi_first_month() or v_m > app.score_today() then raise exception 'This month has no scores'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'Nothing to save'; end if;
  perform pg_advisory_xact_lock(hashtext('score' || v_m::text));
  if app.score_closed(v_m) then return 0; end if;
  insert into public.score_months(month, enroll, eff, effi, base, saved_by, saved_at)
  select v_m, e.enroll, r.eff, r.effi, least(r.base, r.eff + r.effi), app.my_enroll(), now()
    from jsonb_to_recordset(p_rows) as r(enroll text, eff numeric, effi numeric, base numeric)
    join public.employees e on e.enroll = r.enroll and e.active and e.enroll not like 'guest:%' and e.function_key is distinct from 'cbdo'
  on conflict (month, enroll) do update set eff = excluded.eff, effi = excluded.effi, base = excluded.base, saved_by = excluded.saved_by, saved_at = now();
  get diagnostics n = row_count;
  if n > 0 and app.score_today() > app.score_last_day(v_m) then perform app.score_close(v_m); end if;
  return n;
end $$;

-- ---------------------------------------------------------------- grace points
create or replace function public.score_team(p_month date) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select case when not app.is_person() then null else jsonb_build_object('closed', app.score_closed(p_month), 'last_day', app.score_last_day(p_month),
    'people', coalesce((select jsonb_agg(jsonb_build_object('enroll', e.enroll, 'name', e.name, 'total', t.total, 'grace', coalesce(g.points, 0), 'reason', g.reason,
       'room', greatest(0, 100 - greatest(0, t.base + t.gain - t.cut))) order by e.name)
     from public.employees e left join app.score_table(p_month) t on t.enroll = e.enroll left join public.score_grace g on g.month = p_month and g.enroll = e.enroll
    where e.active and e.enroll <> app.my_enroll() and e.function_key is distinct from 'cbdo' and app.is_supervisor_of(e.enroll)), '[]')) end
$$;
create or replace function public.score_grace_save(p_enroll text, p_month date, p_points numeric, p_reason text) returns numeric
language plpgsql security definer set search_path = public, app as $$
declare v_m date := date_trunc('month', p_month)::date; v_room numeric; v_name text;
begin
  if not app.is_person() or p_enroll = app.my_enroll() then raise exception 'You cannot give yourself grace points'; end if;
  if not (app.is_supervisor_of(p_enroll) or app.my_role() = 'admin') then raise exception 'Only the supervisor can give grace points'; end if;
  if app.score_closed(v_m) or app.score_today() > app.score_last_day(v_m) then raise exception 'This month is closed'; end if;
  select e.name into v_name from public.employees e where e.enroll = p_enroll and e.active;
  if coalesce(p_points, 0) = 0 then delete from public.score_grace where month = v_m and enroll = p_enroll; return 0; end if;
  if p_points < 0 then raise exception 'Grace points can only add to the score'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Write why you give these points'; end if;
  select 100 - greatest(0, t.base + t.gain - t.cut) into v_room from app.score_table(v_m) t where t.enroll = p_enroll;
  if v_room is null then raise exception '% has no score in this month yet', v_name; end if;
  if v_room <= 0 then raise exception '% already has 100. No grace points can be given', v_name; end if;
  if p_points > v_room then raise exception 'You can give % at most % points: the score cannot pass 100', v_name, v_room; end if;
  insert into public.score_grace(month, enroll, points, reason, given_by) values (v_m, p_enroll, round(p_points, 1), btrim(p_reason), app.my_enroll())
  on conflict (month, enroll) do update set points = excluded.points, reason = excluded.reason, given_by = excluded.given_by, given_at = now();
  return round(p_points, 1);
end $$;

-- ---------------------------------------------------------------- showcause points for Strategic Planning
-- The employee loses 5 at once. Strategic Planning gains 5 each only when the CBDO confirms, or a System Admin who did not
-- send the showcause or reject the defence. Nobody gains when the showcased person is in Strategic Planning.
create or replace function app.showcause_gain_can(p_case bigint) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce((select app.is_person() and c.enroll <> app.my_enroll() and e.function_key is distinct from 'sp'
                      and app.showcause_marked(c.status, c.replied_at, s.due_at)
                      and not app.score_closed(date_trunc('month', s.created_at at time zone 'Asia/Dhaka')::date)
                      and (app.my_fn() = 'cbdo' or (app.my_role() = 'admin' and s.created_by <> app.my_enroll() and c.decided_by is distinct from app.my_enroll()))
                     from public.showcause_cases c join public.showcauses s on s.id = c.showcause_id join public.employees e on e.enroll = c.enroll where c.id = p_case), false)
$$;
create or replace function public.showcause_gain_list() returns jsonb
language sql stable security definer set search_path = public, app as $$
  select case when not app.is_person() then null else coalesce(jsonb_object_agg(c.id, jsonb_build_object('ok', g.ok, 'by', g.decided_by, 'n', cardinality(g.to_enrolls),
           'can', app.showcause_gain_can(c.id))), '{}') end
    from public.showcause_cases c join public.showcauses s on s.id = c.showcause_id join public.employees e on e.enroll = c.enroll left join public.showcause_gains g on g.case_id = c.id
   where s.created_at > now() - interval '15 months' and e.function_key is distinct from 'sp' and app.showcause_marked(c.status, c.replied_at, s.due_at)
     and (app.my_fn() in ('sp', 'cbdo') or app.my_role() = 'admin')
$$;
create or replace function public.showcause_gain_decide(p_case bigint, p_ok boolean) returns integer
language plpgsql security definer set search_path = public, app as $$
declare v_to text[] := '{}';
begin
  if not app.showcause_gain_can(p_case) then raise exception 'The CBDO confirms this, or a System Admin who did not send or reject it, before the month closes'; end if;
  if p_ok is null then raise exception 'Choose yes or no'; end if;
  if p_ok then select coalesce(array_agg(e.enroll order by e.enroll), '{}') into v_to from public.employees e where e.active and e.function_key = 'sp' and e.enroll not like 'guest:%'; end if;
  insert into public.showcause_gains(case_id, ok, to_enrolls, decided_by) values (p_case, p_ok, v_to, app.my_enroll())
  on conflict (case_id) do update set ok = excluded.ok, to_enrolls = excluded.to_enrolls, decided_by = excluded.decided_by, decided_at = now();
  return cardinality(v_to);
end $$;

-- ---------------------------------------------------------------- the leaderboard
-- p_period: '2026-12' for a month, '2027' for the KPI year that starts in 2027, null for the current month.
create or replace function public.score_board(p_period text default null) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_now date := date_trunc('month', app.score_today())::date; v_first date := app.kpi_first_month();
  v_key text := coalesce(p_period, to_char(app.score_today(), 'YYYY-MM')); v_year boolean; v_m date; v_y0 date; v_start int; v_top int;
  v_all boolean := app.score_all(); v_me text := app.my_enroll(); v_out jsonb; v_closed boolean;
begin
  if not app.is_person() then raise exception 'Only employees can see the leaderboard'; end if;
  if v_key !~ '^\d{4}(-(0[1-9]|1[0-2]))?$' then raise exception 'Choose a month or a year'; end if;
  v_year := length(v_key) = 4; v_top := case when v_year then 20 else 10 end;
  select coalesce((select year_start from public.kpi_settings where id = 1), 1) into v_start;
  if v_year then v_y0 := make_date(v_key::int, v_start, 1); v_closed := app.score_closed((v_y0 + interval '11 months')::date);
  else v_m := (v_key || '-01')::date; v_closed := app.score_closed(v_m); end if;
  with r as (
    select t.enroll, t.eff, t.effi, t.base, t.grace, t.gain, t.cut, t.total, t.place, 1 as months from app.score_table(v_m) t where not v_year
    union all
    select y.enroll, null, null, null, null, null, null, y.total, row_number() over (order by y.total desc, y.months, e.name, y.enroll)::int, y.months
      from (select s.enroll, sum(s.final) as total, count(*)::int as months from public.score_months s
             where v_year and s.final is not null and s.month >= v_y0 and s.month < v_y0 + interval '1 year' group by s.enroll) y join public.employees e on e.enroll = y.enroll)
  select jsonb_build_object('period', v_key, 'closed', v_closed, 'now', to_char(v_now, 'YYYY-MM'), 'year_start', v_start,
    'last_day', case when v_year then null else app.score_last_day(v_m) end,
    'at', (select max(saved_at) from public.score_months where month = coalesce(v_m, v_now)),
    'of', (select count(*) from r), 'all', v_all,
    'months', (select coalesce(jsonb_agg(to_char(g, 'YYYY-MM') order by g desc), '[]') from generate_series(v_first, v_now, interval '1 month') g),
    'me', (select jsonb_build_object('place', r.place, 'total', r.total, 'eff', r.eff, 'effi', r.effi, 'grace', r.grace, 'gain', r.gain, 'cut', r.cut, 'months', r.months) from r where r.enroll = v_me),
    'top', coalesce((select jsonb_agg(jsonb_build_object('place', r.place, 'enroll', r.enroll, 'name', e.name, 'role', e.designation, 'fn', e.function_key, 'total', r.total, 'eff', r.eff, 'effi', r.effi, 'months', r.months) order by r.place)
              from r join public.employees e on e.enroll = r.enroll where r.total > 0 and (v_all or r.place <= v_top)), '[]'),
    -- months this browser should work out now: not closed, and not saved in the last hour
    'calc', case when v_all then (select coalesce(jsonb_agg(to_char(g, 'YYYY-MM') order by g), '[]') from generate_series(v_first, v_now, interval '1 month') g
              where not app.score_closed(g::date) and not exists (select 1 from public.score_months s where s.month = g::date and s.saved_at > now() - interval '1 hour')) else '[]' end)
  into v_out;
  return v_out;
end $$;
-- The winners of closed months and years, for badges: month top 10, year top 20.
create or replace function public.score_awards() returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_start int; v_out jsonb;
begin
  if not app.is_person() then return '[]'; end if;
  select coalesce((select year_start from public.kpi_settings where id = 1), 1) into v_start;
  with m as (select to_char(s.month, 'YYYY-MM') as period, s.enroll, s.rank as place, s.final as total from public.score_months s where s.rank <= 10 and s.final > 0 and s.month > app.score_today() - interval '14 months'),
  yk as (select extract(year from s.month - make_interval(months => v_start - 1))::int as y, s.enroll, s.final, s.month from public.score_months s where s.final is not null),
  y as (select yk.y::text as period, yk.enroll, row_number() over (partition by yk.y order by sum(yk.final) desc, count(*), yk.enroll)::int as place, sum(yk.final) as total
          from yk where (select count(distinct k.month) from yk k where k.y = yk.y) >= 3   -- a year with fewer closed months has no yearly award
           and app.score_closed((make_date(yk.y, v_start, 1) + interval '11 months')::date) group by yk.y, yk.enroll)
  select coalesce(jsonb_agg(jsonb_build_object('period', a.period, 'enroll', a.enroll, 'name', e.name, 'place', a.place, 'total', a.total) order by a.period desc, a.place), '[]') into v_out
    from (select * from m union all select * from y where y.place <= 20 and y.total > 0) a join public.employees e on e.enroll = a.enroll;
  return v_out;
end $$;

revoke execute on function app.score_today(), app.score_last_day(date), app.score_closed(date), app.score_all(), app.score_extra(date), app.score_table(date), app.score_close(date), app.showcause_gain_can(bigint) from public, anon, authenticated;
revoke execute on function public.score_inputs(date), public.score_save(date, jsonb), public.score_team(date), public.score_grace_save(text, date, numeric, text),
  public.showcause_gain_list(), public.showcause_gain_decide(bigint, boolean), public.score_board(text), public.score_awards() from public, anon;
grant execute on function public.score_inputs(date), public.score_save(date, jsonb), public.score_team(date), public.score_grace_save(text, date, numeric, text),
  public.showcause_gain_list(), public.showcause_gain_decide(bigint, boolean), public.score_board(text), public.score_awards() to authenticated;
commit;
notify pgrst, 'reload schema';
select 'The MMS score, grace points, showcause points and leaderboard are ready' as result;
