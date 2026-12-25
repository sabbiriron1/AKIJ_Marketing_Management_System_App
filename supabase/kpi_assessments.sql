-- ---------------------------------------------------------------------------
-- Supervisor assessment: the 15% part of the full monthly score
-- (docs/EVALUATION_SPEC.md 9.3). Each month the supervisor rates each person
-- who reports to them on five points, 1 (weak) to 5 (excellent):
--
--   quality        quality of work
--   ownership      ownership and reliability
--   collaboration  working with others
--   communication  clear and timely communication
--   initiative     initiative and improvement
--
-- score = the average rating ÷ 5 (0.2 to 1.0). One assessment per person per
-- month; the supervisor can change it until the month's KPIs are locked.
-- Run after kpi_revision_rules.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------

create table if not exists public.kpi_assessments (
  id        text primary key default gen_random_uuid()::text,
  enroll    text not null references public.employees(enroll) on delete cascade,
  emp_name  text,
  month     date not null check (month = date_trunc('month', month)::date),
  ratings   jsonb not null,
  score     numeric(4,3) not null check (score between 0 and 1),
  note      text check (char_length(note) <= 1000),
  rated_by  text not null references public.employees(enroll),
  rated_at  timestamptz not null default now(),
  unique (enroll, month)
);
create index if not exists kpi_assessments_month on public.kpi_assessments (month);
alter table public.kpi_assessments enable row level security;

-- Read: the person, whoever rated them, their supervisor, and oversight / leadership / admin.
drop policy if exists kpias_read on public.kpi_assessments;
create policy kpias_read on public.kpi_assessments for select to authenticated using (
  enroll = app.my_enroll() or rated_by = app.my_enroll()
  or app.is_supervisor_of(enroll) or app.sees_all());

-- The supervisor (or admin) rates a person for a month. Nobody rates themself.
-- p_ratings: {"quality":1-5,"ownership":1-5,"collaboration":1-5,"communication":1-5,"initiative":1-5}
create or replace function public.kpi_assessment_save(p_enroll text, p_month date, p_ratings jsonb, p_note text default null)
returns numeric
language plpgsql security definer set search_path = public, app as $$
declare
  v_me    public.employees := app.me();
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_cur   date := date_trunc('month', v_today)::date;
  v_keys  text[] := array['quality','ownership','collaboration','communication','initiative'];
  k       text;
  v_n     numeric;
  v_sum   numeric := 0;
  v_score numeric;
  v_name  text;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can rate'; end if;
  if p_enroll is null or p_enroll = v_me.enroll then raise exception 'You cannot rate yourself'; end if;
  if not (app.is_supervisor_of(p_enroll) or app.my_role() = 'admin') then
    raise exception 'Only the person''s supervisor can rate them';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then raise exception 'Choose a month'; end if;
  if p_month not in (v_cur, (v_cur - interval '1 month')::date) then raise exception 'A rating can be given only for this month or the last one'; end if;
  if exists (select 1 from public.kpi_approvals a where a.enroll = p_enroll and a.month = p_month and a.status = 'locked') then
    raise exception 'This month is locked. Ask Strategic Planning to reopen it.';
  end if;
  if p_ratings is null or jsonb_typeof(p_ratings) <> 'object' then raise exception 'Give all five ratings'; end if;

  foreach k in array v_keys loop
    if coalesce(p_ratings->>k, '') !~ '^[1-5]$' then raise exception 'Give each rating from 1 to 5'; end if;
    v_n := (p_ratings->>k)::numeric;
    v_sum := v_sum + v_n;
  end loop;
  v_score := round(v_sum / (5 * 5), 3);

  select e.name into v_name from public.employees e where e.enroll = p_enroll;
  insert into public.kpi_assessments(enroll, emp_name, month, ratings, score, note, rated_by, rated_at)
  values (p_enroll, v_name, p_month,
          jsonb_build_object('quality', (p_ratings->>'quality')::int, 'ownership', (p_ratings->>'ownership')::int,
                             'collaboration', (p_ratings->>'collaboration')::int, 'communication', (p_ratings->>'communication')::int,
                             'initiative', (p_ratings->>'initiative')::int),
          v_score, nullif(trim(coalesce(p_note, '')), ''), v_me.enroll, now())
  on conflict (enroll, month) do update
    set ratings = excluded.ratings, score = excluded.score, note = excluded.note,
        emp_name = excluded.emp_name, rated_by = excluded.rated_by, rated_at = now();
  return v_score;
end $$;

-- The people who report to the signed-in person, with their rating for the month (if given).
create or replace function public.kpi_assess_team(p_month date)
returns table (enroll text, name text, ratings jsonb, score numeric, note text, rated_at timestamptz)
language sql stable security definer set search_path = public, app as $$
  select e.enroll, e.name, a.ratings, a.score, a.note, a.rated_at
    from public.employees e
    left join public.kpi_assessments a on a.enroll = e.enroll and a.month = p_month
   where e.active and e.enroll <> app.my_enroll()
     and app.my_enroll() not like 'guest:%'
     and app.norm_name(e.supervisor) <> ''
     and app.norm_name(e.supervisor) = app.norm_name((app.me()).name)
   order by e.name
$$;

drop trigger if exists kpi_assessments_audit on public.kpi_assessments;
create trigger kpi_assessments_audit after insert or update or delete on public.kpi_assessments
  for each row execute function app.audit();

grant select on public.kpi_assessments to authenticated;
revoke all on public.kpi_assessments from anon;
revoke execute on function public.kpi_assessment_save(text, date, jsonb, text) from public, anon;
revoke execute on function public.kpi_assess_team(date) from public, anon;
grant execute on function public.kpi_assessment_save(text, date, jsonb, text) to authenticated;
grant execute on function public.kpi_assess_team(date) to authenticated;

-- Check: the table, its read rule and the two functions are in place
select 'kpi_assessments' as item, count(*)::text as detail from public.kpi_assessments
union all
select 'policy ' || policyname, cmd::text from pg_policies where tablename = 'kpi_assessments'
union all
select 'function ' || p.proname, 'ok' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('kpi_assessment_save','kpi_assess_team');
