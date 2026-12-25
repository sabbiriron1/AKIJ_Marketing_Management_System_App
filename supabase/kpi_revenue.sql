-- ---------------------------------------------------------------------------
-- Marketing-Led Revenue roll-up in the MMS: step 3 of moving KPI data out of
-- the Google Sheet. It follows the sheet's rules.
--
-- Each SBU's revenue is typed by its own people; everybody else's revenue KPI
-- (the KPI whose code ends in -F01) is filled in from those figures.
--
--   kpi_revenue_sbus    the SBUs that have somebody typing revenue.
--   kpi_revenue_roles   who does what for an SBU:
--        enter   types the figure (several people: the SBU is their sum)
--        pair    whoever sends first types it; the other gets the same figure
--                and reviews it
--        review  may correct the figure or lock it
--        copy    gets the SBU's figures automatically
--   kpi_revenue_map     for everybody else: the SBUs whose figures are added
--                       up into their revenue KPI.
--
-- An SBU's target is the sum of its typists' own revenue targets (for a pair,
-- one target). A person on "copy" or on a sum does not type the KPI: their
-- report row is written by the database (kpi_reports.auto) every time an SBU
-- figure changes, and is removed again while no SBU has reported.
--
-- The three tables are changed in Supabase for now; a screen for them comes
-- with the admin screens. Run after kpi_report_window.sql, then run the
-- private seed file. Safe to run more than once.
-- ---------------------------------------------------------------------------

create table if not exists public.kpi_revenue_sbus (
  sbu        text primary key,
  sort_order integer not null default 0,
  active     boolean not null default true
);
create table if not exists public.kpi_revenue_roles (
  sbu      text not null references public.kpi_revenue_sbus (sbu) on update cascade on delete cascade,
  enroll   text not null,
  role     text not null check (role in ('enter', 'pair', 'review', 'copy')),
  position integer not null default 0,
  primary key (sbu, enroll, role)
);
create table if not exists public.kpi_revenue_map (
  enroll      text primary key,
  sbus        text[] not null default '{}',
  source_text text not null default ''
);

alter table public.kpi_reports add column if not exists auto boolean not null default false;
alter table public.kpi_reports add column if not exists locked boolean not null default false;
alter table public.kpi_reports add column if not exists review_note text not null default '';

alter table public.kpi_revenue_sbus enable row level security;
alter table public.kpi_revenue_roles enable row level security;
alter table public.kpi_revenue_map enable row level security;
drop policy if exists kpirev_sbus_read on public.kpi_revenue_sbus;
create policy kpirev_sbus_read on public.kpi_revenue_sbus for select to authenticated using (true);
drop policy if exists kpirev_roles_read on public.kpi_revenue_roles;
create policy kpirev_roles_read on public.kpi_revenue_roles for select to authenticated using (true);
drop policy if exists kpirev_map_read on public.kpi_revenue_map;
create policy kpirev_map_read on public.kpi_revenue_map for select to authenticated using (true);
grant select on public.kpi_revenue_sbus, public.kpi_revenue_roles, public.kpi_revenue_map to authenticated;
revoke all on public.kpi_revenue_sbus, public.kpi_revenue_roles, public.kpi_revenue_map from anon;

create or replace function app.kpi_emp_name(p_enroll text) returns text
language sql stable security definer set search_path = public, app as $$
  select coalesce((select d.emp_name from public.kpi_defs d where d.enroll = p_enroll and d.emp_name <> '' order by d.is_revenue desc limit 1),
                  (select e.name from public.employees e where e.enroll = p_enroll limit 1), p_enroll)
$$;

-- For each SBU in a month: who types it (srcs), whose target counts (tsrc), whether a pair is still open,
-- and the pair members who get the figure because the other one sent first (others).
create or replace function app.kpi_revenue_srcs(p_month date)
returns table (sbu text, ord integer, srcs text[], tsrc text[], is_open boolean, others text[])
language plpgsql stable security definer set search_path = public, app as $$
declare
  s      record;
  v_pair text[];
  v_sub  text[];
begin
  for s in select b.sbu, b.sort_order from public.kpi_revenue_sbus b where b.active order by b.sort_order, b.sbu loop
    sbu := s.sbu; ord := s.sort_order; is_open := false; others := '{}';
    srcs := array(select r.enroll from public.kpi_revenue_roles r where r.sbu = s.sbu and r.role = 'enter' order by r.position, r.enroll);
    tsrc := srcs;
    v_pair := array(select r.enroll from public.kpi_revenue_roles r where r.sbu = s.sbu and r.role = 'pair' order by r.position, r.enroll);
    if cardinality(v_pair) > 0 then
      v_sub := array(select r.enroll from public.kpi_reports r
                       join public.kpi_defs d on d.enroll = r.enroll and d.code = r.code and d.is_revenue
                      where r.month = p_month and not r.auto and r.enroll = any (v_pair)
                      order by r.submitted_at, r.enroll);
      if cardinality(v_sub) > 0 then
        srcs := array[v_sub[1]];
        others := array(select x from unnest(v_pair) x where x <> v_sub[1]);
      else
        srcs := v_pair; is_open := true;
      end if;
      tsrc := array[srcs[1]];
    end if;
    return next;
  end loop;
end $$;

-- Each person's part in a month: 'src' types an SBU, 'copy' gets one SBU's figures, 'sum' gets several added up.
-- People not listed type their own revenue KPI.
create or replace function app.kpi_revenue_roles(p_month date)
returns table (enroll text, kind text, sbus text[])
language plpgsql stable security definer set search_path = public, app as $$
declare
  r record;
  m record;
  e text;
  v jsonb := '{}'::jsonb;
begin
  for r in select * from app.kpi_revenue_srcs(p_month) order by ord, sbu loop
    foreach e in array r.srcs loop v := v || jsonb_build_object(e, jsonb_build_object('k', 'src', 's', jsonb_build_array(r.sbu))); end loop;
    foreach e in array r.others loop v := v || jsonb_build_object(e, jsonb_build_object('k', 'copy', 's', jsonb_build_array(r.sbu))); end loop;
    for e in select x.enroll from public.kpi_revenue_roles x where x.sbu = r.sbu and x.role = 'copy' loop
      v := v || jsonb_build_object(e, jsonb_build_object('k', 'copy', 's', jsonb_build_array(r.sbu)));
    end loop;
  end loop;
  for m in select mp.enroll, array(select b.sbu from public.kpi_revenue_sbus b where b.active and b.sbu = any (mp.sbus) order by b.sort_order, b.sbu) as sb
             from public.kpi_revenue_map mp loop
    if not (v ? m.enroll) and cardinality(m.sb) > 0 then
      v := v || jsonb_build_object(m.enroll, jsonb_build_object('k', 'sum', 's', to_jsonb(m.sb)));
    end if;
  end loop;
  return query select j.key, j.value->>'k', array(select jsonb_array_elements_text(j.value->'s')) from jsonb_each(v) j;
end $$;

-- Each SBU's figures for a month.
create or replace function app.kpi_revenue_sbu(p_month date)
returns table (sbu text, ord integer, target numeric, ach numeric, submitted boolean, locked boolean, who text, srcs text[])
language sql stable security definer set search_path = public, app as $$
  select s.sbu, s.ord,
    round(coalesce((select sum(t.target) from unnest(s.tsrc) e
                      join public.kpi_defs d on d.enroll = e and d.is_revenue and d.active
                      join public.kpi_targets t on t.enroll = d.enroll and t.code = d.code and t.month = p_month), 0), 4),
    round(coalesce((select sum(r.achievement) from public.kpi_reports r
                      join public.kpi_defs d on d.enroll = r.enroll and d.code = r.code and d.is_revenue
                     where r.month = p_month and not r.auto and r.enroll = any (s.srcs)), 0), 4),
    exists (select 1 from public.kpi_reports r
              join public.kpi_defs d on d.enroll = r.enroll and d.code = r.code and d.is_revenue
             where r.month = p_month and not r.auto and r.enroll = any (s.srcs)),
    cardinality(s.srcs) > 0 and not exists (
      select 1 from unnest(s.srcs) e where not exists (
        select 1 from public.kpi_reports r join public.kpi_defs d on d.enroll = r.enroll and d.code = r.code and d.is_revenue
         where r.month = p_month and not r.auto and r.locked and r.enroll = e)),
    coalesce((select string_agg(app.kpi_emp_name(e), ', ') from unnest(s.srcs) e), ''),
    s.srcs
  from app.kpi_revenue_srcs(p_month) s
$$;

-- Write (or remove) the automatic revenue rows of a month.
create or replace function app.kpi_revenue_recompute(p_month date) returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  x      record;
  d      public.kpi_defs;
  f      record;
  v_p    record;
  v_acts jsonb;
  v_desc text;
  v_auto text[] := '{}';
  n      integer := 0;
begin
  for x in select * from app.kpi_revenue_roles(p_month) where kind in ('copy', 'sum') loop
    select * into d from public.kpi_defs k where k.enroll = x.enroll and k.is_revenue and k.active order by k.code limit 1;
    if not found then continue; end if;
    v_auto := v_auto || x.enroll;
    select coalesce(sum(g.target), 0) as target, coalesce(sum(g.ach) filter (where g.submitted), 0) as ach,
           coalesce(bool_or(g.submitted), false) as submitted,
           coalesce(array_agg(distinct e) filter (where e is not null), '{}') as srcs
      into f
      from app.kpi_revenue_sbu(p_month) g left join lateral unnest(g.srcs) e on true
     where g.sbu = any (x.sbus);
    -- the join to srcs repeats an SBU once per typist, so take the totals again without it
    select coalesce(sum(g.target), 0) as target, coalesce(sum(g.ach) filter (where g.submitted), 0) as ach
      into v_p from app.kpi_revenue_sbu(p_month) g where g.sbu = any (x.sbus);
    if not f.submitted then
      delete from public.kpi_reports r where r.enroll = x.enroll and r.code = d.code and r.month = p_month and r.auto;
      continue;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('adate', coalesce(a->>'adate', ''), 'edate', coalesce(a->>'edate', ''),
                                                 'act', '[' || g.sbu || ' – ' || app.kpi_emp_name(r.enroll) || '] ' || coalesce(a->>'act', ''),
                                                 'evid', coalesce(a->>'evid', '')) order by g.ord, r.enroll), '[]'::jsonb)
      into v_acts
      from app.kpi_revenue_sbu(p_month) g
      join public.kpi_reports r on r.month = p_month and not r.auto and r.enroll = any (g.srcs)
      join public.kpi_defs k on k.enroll = r.enroll and k.code = r.code and k.is_revenue
      cross join lateral jsonb_array_elements(r.acts) a
     where g.sbu = any (x.sbus);
    v_desc := case when x.kind = 'copy'
                   then 'same figures as ' || x.sbus[1] || coalesce(' (entered by ' || (select g.who from app.kpi_revenue_sbu(p_month) g where g.sbu = x.sbus[1]) || ')', '')
                   else 'sum of ' || array_to_string(x.sbus, ' + ') end;
    insert into public.kpi_reports (enroll, code, month, emp_name, wing, kpi_name, uom, direction, target, achievement, weight,
                                    plan1, plan2, plan3, acts, remarks, auto, locked, review_note, submitted_by, submitted_at)
    select x.enroll, d.code, p_month, d.emp_name, d.wing, d.name, d.uom, d.direction, round(v_p.target, 4), round(v_p.ach, 4), d.weight,
           sum(r.plan1), sum(r.plan2), sum(r.plan3), v_acts, 'AUTO – Marketing-Led Revenue: ' || v_desc, true, false, '', null, now()
      from (select 1) one
      left join public.kpi_reports r on r.month = p_month and not r.auto and r.enroll = any (f.srcs)
           and exists (select 1 from public.kpi_defs k where k.enroll = r.enroll and k.code = r.code and k.is_revenue)
    on conflict (enroll, code, month) do update set
      emp_name = excluded.emp_name, wing = excluded.wing, kpi_name = excluded.kpi_name, uom = excluded.uom, direction = excluded.direction,
      target = excluded.target, achievement = excluded.achievement, weight = excluded.weight,
      plan1 = excluded.plan1, plan2 = excluded.plan2, plan3 = excluded.plan3, acts = excluded.acts, remarks = excluded.remarks,
      auto = true, locked = false, review_note = '', submitted_by = null, submitted_at = now();
    n := n + 1;
  end loop;
  -- automatic rows of people who no longer get one
  delete from public.kpi_reports r using public.kpi_defs k
   where r.month = p_month and r.auto and k.enroll = r.enroll and k.code = r.code and k.is_revenue and not (r.enroll = any (v_auto));
  return n;
end $$;

-- What the signed-in person sees on their revenue KPI for a month (null when they have none).
create or replace function public.kpi_revenue_view(p_month date)
returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_me     text := app.my_enroll();
  v_code   text;
  v_kind   text;
  v_sbus   text[];
  v_rsbus  text[];
  v_own    public.kpi_reports;
  o        jsonb;
begin
  if v_me is null or v_me like 'guest:%' then return null; end if;
  select k.code into v_code from public.kpi_defs k where k.enroll = v_me and k.is_revenue and k.active order by k.code limit 1;
  if v_code is null then return null; end if;
  select r.kind, r.sbus into v_kind, v_sbus from app.kpi_revenue_roles(p_month) r where r.enroll = v_me;
  v_kind := coalesce(v_kind, 'own'); v_sbus := coalesce(v_sbus, '{}');
  o := jsonb_build_object('type', v_kind, 'sbus', to_jsonb(v_sbus), 'code', v_code);

  if v_kind in ('copy', 'sum') then
    o := o || (select jsonb_build_object(
        'target', coalesce(sum(g.target), 0), 'ach', case when bool_or(g.submitted) then coalesce(sum(g.ach) filter (where g.submitted), 0) end,
        'parts', coalesce(jsonb_agg(jsonb_build_object('sbu', g.sbu, 'who', g.who, 'target', g.target,
                   'ach', case when g.submitted then g.ach end, 'submitted', g.submitted, 'locked', g.locked) order by g.ord, g.sbu), '[]'::jsonb),
        'desc', case when v_kind = 'copy' then 'same figures as ' || v_sbus[1] || ' (entered by ' || coalesce(max(g.who), '') || ')'
                     else 'sum of ' || array_to_string(v_sbus, ' + ') end)
      from app.kpi_revenue_sbu(p_month) g where g.sbu = any (v_sbus));
  elsif v_kind = 'src' then
    select * into v_own from public.kpi_reports r where r.enroll = v_me and r.code = v_code and r.month = p_month and not r.auto;
    o := o || jsonb_build_object('sbu', v_sbus[1], 'locked', coalesce(v_own.locked, false), 'note', coalesce(v_own.review_note, ''),
      'open', coalesce((select s.is_open from app.kpi_revenue_srcs(p_month) s where s.sbu = v_sbus[1]), false),
      'partner', coalesce((select string_agg(app.kpi_emp_name(x.enroll), ', ') from public.kpi_revenue_roles x
                            where x.sbu = v_sbus[1] and x.role = 'pair' and x.enroll <> v_me), ''),
      'reviewers', coalesce((select string_agg(app.kpi_emp_name(x.enroll), ', ' order by x.position, x.enroll) from public.kpi_revenue_roles x
                              where x.sbu = v_sbus[1] and x.role = 'review'), ''));
  end if;

  -- the SBU figures this person checks
  v_rsbus := array(select x.sbu from public.kpi_revenue_roles x where x.enroll = v_me and x.role = 'review'
                   union select s.sbu from app.kpi_revenue_srcs(p_month) s where v_me = any (s.others));
  o := o || jsonb_build_object('review', coalesce((
    select jsonb_agg(jsonb_build_object(
             'key', e || '|' || coalesce(k.code, '') || '|' || to_char(p_month, 'YYYY-MM'), 'sbu', s.sbu, 'who', app.kpi_emp_name(e),
             'target', (select t.target from public.kpi_targets t where t.enroll = e and t.code = k.code and t.month = p_month),
             'ach', r.achievement, 'submitted', r.id is not null, 'locked', coalesce(r.locked, false), 'note', coalesce(r.review_note, ''))
           order by s.ord, s.sbu, e)
      from app.kpi_revenue_srcs(p_month) s
      cross join lateral unnest(s.srcs) e
      left join public.kpi_defs k on k.enroll = e and k.is_revenue and k.active
      left join public.kpi_reports r on r.enroll = e and r.code = k.code and r.month = p_month and not r.auto
     where s.sbu = any (v_rsbus)), '[]'::jsonb));
  return o;
end $$;

-- A reviewer corrects or locks SBU figures. p_items: [{key: 'enroll|code|YYYY-MM', ach: number or null, lock: bool}]
create or replace function public.kpi_revenue_review(p_month date, p_items jsonb)
returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  v_me    public.employees := app.me();
  v_block text := app.kpi_report_month_block(p_month);
  v_when  text := to_char(now() at time zone 'Asia/Dhaka', 'DD-Mon-YYYY HH24:MI');
  it      jsonb;
  r       public.kpi_reports;
  v_e     text;
  v_new   numeric;
  v_lock  boolean;
  v_chg   boolean;
  n       integer := 0;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can review revenue'; end if;
  if v_block <> '' then raise exception '%', v_block; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then raise exception 'Send a list of up to 60 figures'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    v_e := split_part(coalesce(it->>'key', ''), '|', 1);
    if not exists (
      select 1 from app.kpi_revenue_srcs(p_month) s
       where v_e = any (s.srcs)
         and (v_me.enroll = any (s.others)
              or exists (select 1 from public.kpi_revenue_roles x where x.sbu = s.sbu and x.enroll = v_me.enroll and x.role = 'review'))) then
      raise exception 'You do not review that SBU''s revenue';
    end if;
    select rp.* into r from public.kpi_reports rp
      join public.kpi_defs k on k.enroll = rp.enroll and k.code = rp.code and k.is_revenue
     where rp.enroll = v_e and rp.month = p_month and not rp.auto;
    if not found or r.locked then continue; end if;
    begin v_new := nullif(it->>'ach', '')::numeric;
    exception when others then raise exception 'The achievement must be a number'; end;
    v_lock := coalesce((it->>'lock')::boolean, false);
    v_chg := v_new is not null and v_new is distinct from r.achievement;
    if not v_chg and not v_lock then continue; end if;
    update public.kpi_reports set
      achievement = case when v_chg then v_new else achievement end,
      locked = v_lock,
      review_note = (case when v_lock then 'Locked by ' else 'Updated by ' end) || v_me.name || ' ' || v_when
                    || case when v_chg then ' (' || coalesce(rtrim(to_char(r.achievement, 'FM999999999990.####'), '.'), 'blank') || ' → '
                                              || rtrim(to_char(v_new, 'FM999999999990.####'), '.') || ')' else '' end
     where id = r.id;
    n := n + 1;
  end loop;
  if n > 0 then perform app.kpi_revenue_recompute(p_month); end if;
  return n;
end $$;

-- Save your own report (replaces the first version): follows the reporting window and the revenue rules.
create or replace function public.kpi_report_save(p_month date, p_entries jsonb)
returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  v_me    public.employees := app.me();
  v_block text;
  v_kind  text;
  v_rev   boolean := false;
  it      jsonb;
  a       jsonb;
  d       public.kpi_defs;
  v_code  text;
  v_ach   numeric;
  v_p     numeric[];
  v_acts  jsonb;
  v_tgt   numeric;
  n       integer := 0;
  i       integer;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can report KPIs'; end if;
  v_block := app.kpi_report_month_block(p_month);
  if v_block <> '' then raise exception '%', v_block; end if;
  if exists (select 1 from public.kpi_approvals x where x.enroll = v_me.enroll and x.month = p_month and x.status = 'locked') then
    raise exception 'A KPI for this month is already locked. Ask Strategic Planning to reopen it.';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) > 100 then
    raise exception 'Send a list of up to 100 KPIs';
  end if;
  select r.kind into v_kind from app.kpi_revenue_roles(p_month) r where r.enroll = v_me.enroll;

  for it in select * from jsonb_array_elements(p_entries) loop
    v_code := trim(coalesce(it->>'code', ''));
    select * into d from public.kpi_defs k where k.enroll = v_me.enroll and k.code = v_code and k.active;
    if not found then raise exception 'KPI % is not set for you', v_code; end if;
    if d.is_revenue then
      -- filled in automatically, or already locked by a reviewer: not typed by this person
      if coalesce(v_kind, 'own') in ('copy', 'sum') then continue; end if;
      if exists (select 1 from public.kpi_reports r where r.enroll = v_me.enroll and r.code = d.code and r.month = p_month and r.locked) then continue; end if;
    end if;
    begin
      v_ach := nullif(it->>'ach', '')::numeric;
      v_p := array[nullif(it->'plans'->>0, '')::numeric, nullif(it->'plans'->>1, '')::numeric, nullif(it->'plans'->>2, '')::numeric];
    exception when others then raise exception '%: achievement and plans must be numbers', v_code;
    end;
    v_acts := '[]'::jsonb;
    if jsonb_typeof(it->'acts') = 'array' then
      if jsonb_array_length(it->'acts') > 60 then raise exception '%: at most 60 activities', v_code; end if;
      i := 0;
      for a in select * from jsonb_array_elements(it->'acts') loop
        i := i + 1;
        if trim(coalesce(a->>'act', '')) = '' then raise exception '% row %: enter what was done', v_code, i; end if;
        if coalesce(a->>'evid', '') !~* '^https?://\S+' then raise exception '% row %: evidence link required (http:// or https://)', v_code, i; end if;
        if coalesce(a->>'adate', '') !~ '^(\d{4}-\d{2}-\d{2})?$' or coalesce(a->>'edate', '') !~ '^(\d{4}-\d{2}-\d{2})?$' then
          raise exception '% row %: dates must be like 2026-12-31', v_code, i;
        end if;
        if coalesce(a->>'adate', '') <> '' and coalesce(a->>'edate', '') <> '' and (a->>'edate') < (a->>'adate') then
          raise exception '% row %: end date is before the start date', v_code, i;
        end if;
        v_acts := v_acts || jsonb_build_array(jsonb_build_object(
          'adate', coalesce(a->>'adate', ''), 'edate', coalesce(a->>'edate', ''),
          'act', left(trim(a->>'act'), 2000), 'evid', left(trim(a->>'evid'), 1000)));
      end loop;
    end if;
    if v_ach is null and jsonb_array_length(v_acts) = 0 and v_p[1] is null and v_p[2] is null and v_p[3] is null then continue; end if;

    select t.target into v_tgt from public.kpi_targets t where t.enroll = v_me.enroll and t.code = d.code and t.month = p_month;
    insert into public.kpi_reports (enroll, code, month, emp_name, wing, kpi_name, uom, direction, target, achievement, weight,
                                    plan1, plan2, plan3, acts, auto, submitted_by, submitted_at)
    values (v_me.enroll, d.code, p_month, d.emp_name, d.wing, d.name, d.uom, d.direction, v_tgt, v_ach, d.weight,
            v_p[1], v_p[2], v_p[3], v_acts, false, v_me.enroll, now())
    on conflict (enroll, code, month) do update set
      emp_name = excluded.emp_name, wing = excluded.wing, kpi_name = excluded.kpi_name, uom = excluded.uom, direction = excluded.direction,
      target = excluded.target, achievement = excluded.achievement, weight = excluded.weight,
      plan1 = excluded.plan1, plan2 = excluded.plan2, plan3 = excluded.plan3, acts = excluded.acts,
      auto = false, remarks = case when public.kpi_reports.auto then '' else public.kpi_reports.remarks end,
      submitted_by = excluded.submitted_by, submitted_at = now();
    if d.is_revenue then v_rev := true; end if;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing to save: fill in at least one KPI.'; end if;
  if v_rev then perform app.kpi_revenue_recompute(p_month); end if;
  return n;
end $$;

drop trigger if exists kpi_revenue_sbus_audit on public.kpi_revenue_sbus;
create trigger kpi_revenue_sbus_audit after insert or update or delete on public.kpi_revenue_sbus for each row execute function app.audit();
drop trigger if exists kpi_revenue_roles_audit on public.kpi_revenue_roles;
create trigger kpi_revenue_roles_audit after insert or update or delete on public.kpi_revenue_roles for each row execute function app.audit();
drop trigger if exists kpi_revenue_map_audit on public.kpi_revenue_map;
create trigger kpi_revenue_map_audit after insert or update or delete on public.kpi_revenue_map for each row execute function app.audit();

revoke execute on function public.kpi_revenue_view(date), public.kpi_revenue_review(date, jsonb) from public, anon;
grant execute on function public.kpi_revenue_view(date), public.kpi_revenue_review(date, jsonb) to authenticated;
revoke execute on function app.kpi_revenue_recompute(date) from public, anon, authenticated;

-- Check
select 'revenue tables' as item, (select count(*) from public.kpi_revenue_sbus)::text || ' SBUs, '
       || (select count(*) from public.kpi_revenue_roles)::text || ' roles, ' || (select count(*) from public.kpi_revenue_map)::text || ' people mapped' as detail
union all select 'function ' || proname, 'ok' from pg_proc
 where proname in ('kpi_revenue_view', 'kpi_revenue_review', 'kpi_revenue_recompute', 'kpi_revenue_roles', 'kpi_revenue_sbu', 'kpi_report_save');
