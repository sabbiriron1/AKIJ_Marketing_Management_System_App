-- ---------------------------------------------------------------------------
-- KPI admin screens on the MMS: step 4 of moving KPI data out of the Google
-- Sheet. Everything here is for the System Admin only.
--
--   kpi_report_admin_edit     correct a saved report (not an automatic revenue row)
--   kpi_report_admin_delete   delete a saved report
--   kpi_defs_admin_save       set a person's KPIs, weights and monthly targets,
--                             and the SBUs added up into their revenue KPI
--   kpi_revenue_roles_save    who types, pairs, reviews and copies each SBU's revenue
--
-- Run after kpi_revenue.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------

create or replace function app.kpi_admin_only() returns void
language plpgsql stable security definer set search_path = public, app as $$
begin
  if coalesce(app.my_role(), '') <> 'admin' or coalesce(app.my_enroll(), 'guest:') like 'guest:%' then
    raise exception 'Only the System Admin can do this';
  end if;
end $$;

-- p_fields: {ach, plans: [a, b, c], acts: [{adate, edate, act, evid}], check, remark}
create or replace function public.kpi_report_admin_edit(p_id uuid, p_fields jsonb)
returns void
language plpgsql security definer set search_path = public, app as $$
declare
  r      public.kpi_reports;
  a      jsonb;
  v_acts jsonb := '[]'::jsonb;
  v_ach  numeric;
  v_p    numeric[];
  i      integer := 0;
begin
  perform app.kpi_admin_only();
  select * into r from public.kpi_reports x where x.id = p_id;
  if not found then raise exception 'That report no longer exists. Refresh the list.'; end if;
  if r.auto then raise exception 'This row is filled in automatically from the SBU figures. Change the SBU''s report instead.'; end if;
  begin
    v_ach := nullif(p_fields->>'ach', '')::numeric;
    v_p := array[nullif(p_fields->'plans'->>0, '')::numeric, nullif(p_fields->'plans'->>1, '')::numeric, nullif(p_fields->'plans'->>2, '')::numeric];
  exception when others then raise exception 'Achievement and plans must be numbers';
  end;
  if jsonb_typeof(p_fields->'acts') = 'array' then
    if jsonb_array_length(p_fields->'acts') > 60 then raise exception 'At most 60 activities'; end if;
    for a in select * from jsonb_array_elements(p_fields->'acts') loop
      i := i + 1;
      if trim(coalesce(a->>'act', '')) = '' then raise exception 'Activity %: enter what was done', i; end if;
      if coalesce(a->>'evid', '') !~* '^https?://\S+' then raise exception 'Activity %: evidence link required (http:// or https://)', i; end if;
      if coalesce(a->>'adate', '') !~ '^(\d{4}-\d{2}-\d{2})?$' or coalesce(a->>'edate', '') !~ '^(\d{4}-\d{2}-\d{2})?$' then
        raise exception 'Activity %: dates must be like 10-Dec-2026', i;
      end if;
      v_acts := v_acts || jsonb_build_array(jsonb_build_object(
        'adate', coalesce(a->>'adate', ''), 'edate', coalesce(a->>'edate', ''),
        'act', left(trim(a->>'act'), 2000), 'evid', left(trim(a->>'evid'), 1000)));
    end loop;
  end if;
  update public.kpi_reports set achievement = v_ach, plan1 = v_p[1], plan2 = v_p[2], plan3 = v_p[3], acts = v_acts,
         manager_check = left(coalesce(p_fields->>'check', ''), 60), remarks = left(coalesce(p_fields->>'remark', ''), 2000)
   where id = p_id;
  if exists (select 1 from public.kpi_defs k where k.enroll = r.enroll and k.code = r.code and k.is_revenue) then
    perform app.kpi_revenue_recompute(r.month);
  end if;
end $$;

create or replace function public.kpi_report_admin_delete(p_id uuid)
returns void
language plpgsql security definer set search_path = public, app as $$
declare
  r public.kpi_reports;
begin
  perform app.kpi_admin_only();
  select * into r from public.kpi_reports x where x.id = p_id;
  if not found then raise exception 'That report no longer exists. Refresh the list.'; end if;
  delete from public.kpi_reports where id = p_id;
  -- the supervisor's approval request goes with the report, so nobody is asked to approve a figure that is gone
  delete from public.kpi_approvals a where a.enroll = r.enroll and a.kpi_code = r.code and a.month = r.month;
  if exists (select 1 from public.kpi_defs k where k.enroll = r.enroll and k.code = r.code and k.is_revenue) then
    perform app.kpi_revenue_recompute(r.month);
  end if;
end $$;

-- Set one person's KPIs. KPIs not in the list are switched off (their old reports stay).
-- p_kpis: [{code, name, freq, wt (0.2 for 20%), uom, dir, tdef, desc, measure, evreq, targets: {"2027-01": 10, ...}}]
-- p_months: the months shown on the screen ("2027-01"); a blank target for one of them removes that target.
-- p_sbus: null leaves the revenue mapping as it is.
create or replace function public.kpi_defs_admin_save(p_enroll text, p_name text, p_wing text, p_kpis jsonb, p_months text[],
                                                      p_sbus text[], p_sbu_text text)
returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  it      jsonb;
  m       text;
  v_code  text;
  v_wt    numeric;
  v_t     numeric;
  v_codes text[] := '{}';
  n       integer := 0;
begin
  perform app.kpi_admin_only();
  if coalesce(trim(p_enroll), '') = '' or p_enroll like 'guest:%' then raise exception 'Choose an employee'; end if;
  if coalesce(trim(p_wing), '') = '' then raise exception 'Choose the wing / function'; end if;
  if p_kpis is null or jsonb_typeof(p_kpis) <> 'array' or jsonb_array_length(p_kpis) > 40 then raise exception 'Send a list of up to 40 KPIs'; end if;
  if exists (select 1 from unnest(coalesce(p_months, '{}')) x where x !~ '^\d{4}-\d{2}$') then raise exception 'Months must be like 2027-01'; end if;

  for it in select * from jsonb_array_elements(p_kpis) loop
    n := n + 1;
    v_code := upper(trim(coalesce(it->>'code', '')));
    if v_code !~ '^[A-Z0-9]{1,6}-[A-Z][0-9]{2}$' then raise exception 'KPI %: the code must be like DG-I05', n; end if;
    if v_code = any (v_codes) then raise exception 'KPI code % is used twice', v_code; end if;
    if trim(coalesce(it->>'name', '')) = '' then raise exception '%: enter the KPI name', v_code; end if;
    begin v_wt := nullif(it->>'wt', '')::numeric;
    exception when others then raise exception '%: the weight must be a number', v_code; end;
    if v_wt is null or v_wt <= 0 or v_wt > 1 then raise exception '%: the weight must be between 0 and 100%%', v_code; end if;
    v_codes := v_codes || v_code;

    insert into public.kpi_defs (enroll, emp_name, wing, code, name, frequency, weight, uom, direction, target_def, description,
                                 how_measured, evidence_required, source, sort_order, active, updated_by, updated_at)
    values (p_enroll, coalesce(nullif(trim(p_name), ''), app.kpi_emp_name(p_enroll)), trim(p_wing), v_code, trim(it->>'name'),
            coalesce(nullif(it->>'freq', ''), 'Monthly'), v_wt, coalesce(nullif(it->>'uom', ''), '#'),
            case when it->>'dir' = 'Min' then 'Min' else 'Max' end, coalesce(it->>'tdef', ''), coalesce(it->>'desc', ''),
            coalesce(it->>'measure', ''), coalesce(it->>'evreq', ''), 'app', n, true, app.my_enroll(), now())
    on conflict (enroll, code) do update set
      emp_name = excluded.emp_name, wing = excluded.wing, name = excluded.name, frequency = excluded.frequency, weight = excluded.weight,
      uom = excluded.uom, direction = excluded.direction, target_def = excluded.target_def, description = excluded.description,
      how_measured = excluded.how_measured, evidence_required = excluded.evidence_required, sort_order = excluded.sort_order,
      active = true, updated_by = excluded.updated_by, updated_at = now();

    foreach m in array coalesce(p_months, '{}') loop
      begin v_t := nullif(it->'targets'->>m, '')::numeric;
      exception when others then raise exception '%: the target for % must be a number', v_code, m; end;
      if v_t is null then
        delete from public.kpi_targets t where t.enroll = p_enroll and t.code = v_code and t.month = (m || '-01')::date;
      else
        insert into public.kpi_targets (enroll, code, month, target) values (p_enroll, v_code, (m || '-01')::date, v_t)
        on conflict (enroll, code, month) do update set target = excluded.target;
      end if;
    end loop;
  end loop;

  update public.kpi_defs set active = false, updated_by = app.my_enroll(), updated_at = now()
   where enroll = p_enroll and active and not (code = any (v_codes));

  if p_sbus is not null then
    insert into public.kpi_revenue_map (enroll, sbus, source_text)
    values (p_enroll, array(select b.sbu from public.kpi_revenue_sbus b where b.sbu = any (p_sbus) order by b.sort_order, b.sbu), coalesce(p_sbu_text, ''))
    on conflict (enroll) do update set sbus = excluded.sbus, source_text = excluded.source_text;
  end if;
  perform app.kpi_revenue_recompute(app.kpi_open_month());
  return n;
end $$;

-- Replace the revenue roles. p_rows: [{sbu, active, enter: [enroll], pair: [...], review: [...], copy: [...]}]
create or replace function public.kpi_revenue_roles_save(p_rows jsonb)
returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  it     jsonb;
  v_sbu  text;
  v_role text;
  e      text;
  v_all  text[] := '{}';
  n      integer := 0;
  i      integer;
begin
  perform app.kpi_admin_only();
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 60 then
    raise exception 'Send the list of SBUs';
  end if;
  for it in select * from jsonb_array_elements(p_rows) loop
    v_sbu := trim(coalesce(it->>'sbu', ''));
    if v_sbu = '' then raise exception 'Every row needs an SBU name'; end if;
    if v_sbu = any (v_all) then raise exception 'SBU % is listed twice', v_sbu; end if;
    if jsonb_array_length(coalesce(it->'enter', '[]'::jsonb)) > 0 and jsonb_array_length(coalesce(it->'pair', '[]'::jsonb)) > 0 then
      raise exception '%: use either "Types the figure" or "Pair", not both', v_sbu;
    end if;
    if jsonb_array_length(coalesce(it->'pair', '[]'::jsonb)) = 1 then raise exception '%: a pair needs two people', v_sbu; end if;
    for e in select jsonb_array_elements_text(coalesce(it->'enter', '[]'::jsonb) || coalesce(it->'pair', '[]'::jsonb)
                                              || coalesce(it->'review', '[]'::jsonb) || coalesce(it->'copy', '[]'::jsonb)) loop
      if not exists (select 1 from public.kpi_defs k where k.enroll = e and k.is_revenue and k.active) then
        raise exception '%: Enroll % has no Marketing-Led Revenue KPI', v_sbu, e;
      end if;
    end loop;
    v_all := v_all || v_sbu; n := n + 1;
    insert into public.kpi_revenue_sbus (sbu, sort_order, active) values (v_sbu, n, coalesce((it->>'active')::boolean, true))
    on conflict (sbu) do update set sort_order = excluded.sort_order, active = excluded.active;
    delete from public.kpi_revenue_roles x where x.sbu = v_sbu;
    foreach v_role in array array['enter', 'pair', 'review', 'copy'] loop
      i := 0;
      for e in select jsonb_array_elements_text(coalesce(it->v_role, '[]'::jsonb)) loop
        i := i + 1;
        insert into public.kpi_revenue_roles (sbu, enroll, role, position) values (v_sbu, e, v_role, i) on conflict do nothing;
      end loop;
    end loop;
  end loop;
  -- an SBU left out of the list is switched off, not deleted, so old mappings still make sense
  update public.kpi_revenue_sbus set active = false where not (sbu = any (v_all)) and active;
  perform app.kpi_revenue_recompute(app.kpi_open_month());
  return n;
end $$;

revoke execute on function public.kpi_report_admin_edit(uuid, jsonb), public.kpi_report_admin_delete(uuid),
  public.kpi_defs_admin_save(text, text, text, jsonb, text[], text[], text), public.kpi_revenue_roles_save(jsonb) from public, anon;
grant execute on function public.kpi_report_admin_edit(uuid, jsonb), public.kpi_report_admin_delete(uuid),
  public.kpi_defs_admin_save(text, text, text, jsonb, text[], text[], text), public.kpi_revenue_roles_save(jsonb) to authenticated;

-- Check
select 'function ' || proname as item, 'ok' as detail from pg_proc
 where proname in ('kpi_report_admin_edit', 'kpi_report_admin_delete', 'kpi_defs_admin_save', 'kpi_revenue_roles_save') order by 1;
