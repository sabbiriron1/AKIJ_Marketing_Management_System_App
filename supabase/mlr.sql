-- =====================================================================
-- Marketing Led Revenue (ROMI) — run after schema.sql. Safe to re-run.
--
-- A brand's Marketing Led Revenue for a month is the sum of three gates:
--   offline — the Brand Custodians (Brand / Portfolio Management)
--   digital — Digital Management
--   pr      — PR & Media Management
-- Digital and PR enter the revenue their own gate traced. The Brand Custodians do
-- not type a revenue figure: they enter the SBU's sales, gross profit %, how they
-- know marketing's part, and their offline campaigns; the Offline gate revenue is
-- calculated (as in the Google ROMI system):
--   estimate = source:   sales from customers brought by offline marketing × credit % (setting, 60%)
--              share:    total sales × marketing share % (given by Strategic Planning)
--              baseline: total sales − expected sales without offline marketing (not below 0)
--              traced:   0 (only campaign-traced revenue counts)
--   Offline gate revenue = the larger of the estimate and the revenue traced to the campaigns.
-- Each campaign's cost (spend + staff effort) is spread over the months it keeps
-- working; ROMI = (revenue × gross profit % − this month's cost) ÷ this month's cost.
-- Each gate reports once per SBU per month, on the 1st–5th of the next month
-- (later is allowed but marked late). Any member of the gate's function who
-- covers the SBU may submit; PR covers every SBU. The submitter's supervisor
-- approves, rejects or sends it back through the normal sign-off flow
-- (signoff_events); only approved figures count.
--
-- Zone comparison (method 'zones', the recommended one): the Brand Custodian gives each zone's
-- sales a year earlier (same month) and this month, and the zones with marketing activity are
-- compared with the zones without. The untouched zones' growth sets the "expected" sales of the
-- active zones; the lift (actual − expected) is the estimate. Reliability: B (4+ zones), B- (fewer),
-- C (no untouched zone: seasonality baseline).
-- Registers (Brand tab): demarcation, campaign and commission/trade-offer registers per brand. The
-- Offline form takes its campaigns and offers from them (read-only); the Brand Custodian enters only
-- the expense of each. IDs are automatic. A brand's registers can be read and changed by its Brand
-- Custodians, the approver of those custodians, and the System Admin — nobody else.
--
-- Each person's Marketing-Led Revenue KPI (*-F01) for the month:
--   Brand            — the full total (all three gates) of the SBUs they cover
--   Digital, PR      — only their own gate's revenue for the SBUs they cover
--   everyone else    — the full total of the SBUs they cover
-- Revenue figures are visible to the gate's own function, the approver and the
-- submitter's supervisor, Strategic Planning, leadership and the System Admin.
-- Supporting staff see their own total through mlr_kpi(), not the reports.
-- =====================================================================

create table if not exists public.mlr_sbus (
  sbu    text primary key,          -- same names as the Google ROMI sheets
  label  text not null,
  sort   integer not null default 0,
  active boolean not null default true
);

-- Who covers which SBU (from the KPI sheet's "SBU Mapping" tab).
create table if not exists public.mlr_cover (
  enroll text not null references public.employees(enroll) on delete cascade,
  sbu    text not null references public.mlr_sbus(sbu) on update cascade on delete cascade,
  primary key (enroll, sbu)
);

-- Each person's monthly Marketing-Led Revenue target, BDT crore (KPI *-F01).
create table if not exists public.mlr_targets (
  enroll       text not null references public.employees(enroll) on delete cascade,
  month        date not null check (extract(day from month) = 1),
  target_crore numeric(14,4) not null check (target_crore >= 0),
  primary key (enroll, month)
);

-- One gate's report for one SBU and month. Written only through mlr_submit().
create table if not exists public.mlr_reports (
  id              text primary key default gen_random_uuid()::text,
  month           date not null check (extract(day from month) = 1),
  sbu             text not null references public.mlr_sbus(sbu) on update cascade,
  gate            text not null check (gate in ('offline','digital','pr')),
  batch_id        text not null,              -- the form submission it came in
  submitted_by    text not null references public.employees(enroll),
  approver_enroll text references public.employees(enroll) on delete set null,
  signoff_id      text references public.signoff_events(id) on delete set null,
  status          text not null default 'pending' check (status in ('pending','approved','revision','rejected')),
  no_revenue      boolean not null default false,
  total_sales     numeric(16,2) check (total_sales >= 0),   -- offline gate: the SBU's total sales
  gp_pct          numeric(6,2) check (gp_pct between 0 and 100),
  revenue         numeric(16,2) not null default 0 check (revenue >= 0),
  spend           numeric(16,2) not null default 0 check (spend >= 0),
  lines           jsonb not null default '[]'::jsonb,
  notes           text,
  late            boolean not null default false,
  round           integer not null default 0,
  submitted_at    timestamptz not null default now(),
  decided_at      timestamptz,
  decision_note   text,
  unique (month, sbu, gate)
);
create index if not exists mlr_reports_batch on public.mlr_reports (batch_id);
create index if not exists mlr_reports_signoff on public.mlr_reports (signoff_id);
-- Offline gate (Brand Custodian) inputs and the calculation's results
alter table public.mlr_reports add column if not exists method         text check (method in ('source','share','baseline','traced'));
alter table public.mlr_reports add column if not exists method_value   numeric(16,2);   -- sourced sales / share % / expected sales
alter table public.mlr_reports add column if not exists credit_pct     numeric(6,2);    -- the credit % used (source method)
alter table public.mlr_reports add column if not exists est_revenue    numeric(16,2);
alter table public.mlr_reports add column if not exists traced_revenue numeric(16,2);
alter table public.mlr_reports add column if not exists new_customers  integer check (new_customers >= 0);
alter table public.mlr_reports add column if not exists romi_link      text;            -- detailed ROMI sheet (optional, may come later)
-- Zone comparison (method 'zones')
alter table public.mlr_reports drop constraint if exists mlr_reports_method_check;
alter table public.mlr_reports add constraint mlr_reports_method_check check (method in ('zones','source','share','baseline','traced','direct','recruit'));
alter table public.mlr_reports add column if not exists zones          jsonb not null default '[]'::jsonb;   -- [{zone, base, actual, active}]
alter table public.mlr_reports add column if not exists season_idx     numeric(6,3);
alter table public.mlr_reports add column if not exists zone_grade     text check (zone_grade in ('B','B-','C'));
alter table public.mlr_reports add column if not exists zone_mode      text check (zone_mode in ('zones','baseline'));
alter table public.mlr_reports add column if not exists lift_raw       numeric(16,2);   -- actual − expected, before the floor at 0

-- Calculation settings (System Admin)
create table if not exists public.mlr_settings (
  id             integer primary key default 1 check (id = 1),
  credit_pct     numeric(6,2) not null default 60 check (credit_pct between 0 and 100),   -- source method: share of marketing-brought sales credited
  profit_bar_pct numeric(6,2) not null default 20 check (profit_bar_pct between -100 and 1000), -- ROMI needed to call a result "Profitable"
  updated_by     text,
  updated_at     timestamptz not null default now()
);
insert into public.mlr_settings (id) values (1) on conflict (id) do nothing;

-- Key for the Google ROMI sheet to read approved reports (stored as a hash only).
create table if not exists app.mlr_export_key (
  id         integer primary key default 1 check (id = 1),
  key_hash   text not null,
  created_by text,
  created_at timestamptz not null default now()
);
revoke all on app.mlr_export_key from public, anon, authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function app.mlr_gate_of(p_fn text) returns text
language sql immutable as $$
  select case p_fn when 'brand' then 'offline' when 'digital' then 'digital' when 'pr' then 'pr' end
$$;
create or replace function app.mlr_fn_of_gate(p_gate text) returns text
language sql immutable as $$
  select case p_gate when 'offline' then 'brand' when 'digital' then 'digital' when 'pr' then 'pr' end
$$;
create or replace function app.mlr_gate_label(p_gate text) returns text
language sql immutable as $$
  select case p_gate when 'offline' then 'Offline gate' when 'digital' then 'Digital gate' when 'pr' then 'PR' end
$$;
-- the month being reported now (last month, Dhaka time)
create or replace function app.mlr_report_month() returns date
language sql stable as $$
  select (date_trunc('month', (now() at time zone 'Asia/Dhaka')::date) - interval '1 month')::date
$$;
-- Who signs off: the recorded supervisor when on the team list, else the
-- function's lead, else the System Admin. Never the person themself.
create or replace function app.mlr_approver(p_enroll text) returns text
language sql stable security definer set search_path = public, app as $$
  select coalesce(
    (select s.enroll from public.employees s, public.employees t
      where t.enroll = p_enroll and s.active and s.enroll <> p_enroll
        and app.norm_name(t.supervisor) <> '' and app.norm_name(s.name) = app.norm_name(t.supervisor)
      order by s.enroll limit 1),
    (select s.enroll from public.employees s, public.employees t
      where t.enroll = p_enroll and s.active and s.enroll <> p_enroll
        and s.role = 'lead' and s.function_key = t.function_key
      order by s.enroll limit 1),
    (select s.enroll from public.employees s
      where s.active and s.enroll <> p_enroll and s.role = 'admin' order by s.enroll limit 1))
$$;
-- May the signed-in person see this report's figures?
create or replace function app.mlr_can_see(p_gate text, p_by text, p_approver text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_enroll() not like 'guest:%' and (
       app.my_role() in ('oversight','admin','leadership')
    or app.my_fn() = app.mlr_fn_of_gate(p_gate)
    or p_approver = app.my_enroll()
    or app.is_supervisor_of(p_by)), false)
$$;

-- ---------------------------------------------------------------- Brand registers
-- Who may use a brand's registers: its Brand Custodians (mlr_cover), the approver of those
-- custodians, and the System Admin. Nobody else (not even oversight).
create or replace function app.mlr_reg_can(p_sbu text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_enroll() not like 'guest:%' and (
       app.my_role() = 'admin'
    or exists (select 1 from public.mlr_cover c where c.sbu = p_sbu and c.enroll = app.my_enroll())
    or exists (select 1 from public.mlr_cover c join public.employees e on e.enroll = c.enroll and e.active
                where c.sbu = p_sbu and c.enroll <> app.my_enroll() and app.mlr_approver(c.enroll) = app.my_enroll())), false)
$$;

create table if not exists public.mlr_reg_seq (key text primary key, n integer not null default 0);
alter table public.mlr_reg_seq enable row level security;       -- no policy: only the triggers below touch it

create table if not exists public.mlr_demarc (
  id              text primary key default gen_random_uuid()::text,   -- replaced by ACCL-DM-0001 style on insert
  sbu             text not null references public.mlr_sbus(sbu) on update cascade,
  level           text not null check (level in ('single','zone','region','area','territory')),
  name            text not null check (length(trim(name)) between 1 and 200),
  parent_id       text references public.mlr_demarc(id) on delete restrict,
  created_by      text,
  created_by_name text,
  created_at      timestamptz not null default now()
);
create index if not exists mlr_demarc_sbu on public.mlr_demarc (sbu);
create table if not exists public.mlr_campaigns (
  id              text primary key default gen_random_uuid()::text,   -- ACCL-MC-26-0001
  sbu             text not null references public.mlr_sbus(sbu) on update cascade,
  name            text not null check (length(trim(name)) between 1 and 200),
  activity_type   text not null check (activity_type in ('ATL','Digital','BTL','OOH','Research','Gifts & Printing','Others')),
  channel         text,
  kind            text,
  status          text not null default 'active' check (status in ('draft','active','closed')),
  start_date      date not null,
  end_date        date not null,
  kpi             text,
  readout         boolean not null default false,
  notes           text,
  budgets         jsonb not null default '[]'::jsonb,                  -- [{demarc_id, amount}]
  created_by      text,
  created_by_name text,
  created_at      timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists mlr_campaigns_sbu on public.mlr_campaigns (sbu);
create table if not exists public.mlr_offers (
  id              text primary key default gen_random_uuid()::text,   -- ACCL-OF-26-0001
  sbu             text not null references public.mlr_sbus(sbu) on update cascade,
  name            text not null check (length(trim(name)) between 1 and 200),
  kind            text not null check (kind in ('Commission','Trade offer','Offer')),
  terms           text,
  status          text not null default 'active' check (status in ('draft','active','closed')),
  start_date      date not null,
  end_date        date not null,
  notes           text,
  budgets         jsonb not null default '[]'::jsonb,
  created_by      text,
  created_by_name text,
  created_at      timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists mlr_offers_sbu on public.mlr_offers (sbu);

-- Automatic ID and "registered by"; a counter that never goes back, so a deleted ID is never given again.
create or replace function app.mlr_reg_stamp() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare v_code text := case tg_table_name when 'mlr_demarc' then 'DM' when 'mlr_campaigns' then 'MC' else 'OF' end;
        v_key text := tg_table_name || '|' || new.sbu; v_n integer; v_hi integer;
begin
  if tg_op = 'INSERT' then
    execute format('select coalesce(max(substring(id from ''-([0-9]+)$'')::integer), 0) from public.%I where sbu = $1 and id ~ ''-[0-9]+$''', tg_table_name)
      into v_hi using new.sbu;
    insert into public.mlr_reg_seq as q (key, n) values (v_key, v_hi + 1)
      on conflict (key) do update set n = greatest(q.n, v_hi) + 1 returning n into v_n;
    new.id := new.sbu || '-' || v_code || case when tg_table_name = 'mlr_demarc' then '' else '-' || to_char((now() at time zone 'Asia/Dhaka'), 'YY') end
              || '-' || lpad(v_n::text, 4, '0');
    new.created_by := app.my_enroll();
    new.created_by_name := (select name from public.employees where enroll = app.my_enroll());
    new.created_at := now();
  else   -- an update never changes the ID, the brand or who registered it
    new.id := old.id; new.sbu := old.sbu; new.created_by := old.created_by; new.created_by_name := old.created_by_name; new.created_at := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists mlr_demarc_stamp    on public.mlr_demarc;
drop trigger if exists mlr_campaigns_stamp on public.mlr_campaigns;
drop trigger if exists mlr_offers_stamp    on public.mlr_offers;
create trigger mlr_demarc_stamp    before insert or update on public.mlr_demarc    for each row execute function app.mlr_reg_stamp();
create trigger mlr_campaigns_stamp before insert or update on public.mlr_campaigns for each row execute function app.mlr_reg_stamp();
create trigger mlr_offers_stamp    before insert or update on public.mlr_offers    for each row execute function app.mlr_reg_stamp();

-- A demarcation with budget on it, and a campaign/offer with expenses already reported, cannot be deleted.
create or replace function app.mlr_reg_guard_delete() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare v_ids text;
begin
  if tg_table_name = 'mlr_demarc' then
    select string_agg(x.id, ', ') into v_ids from (
      select id, budgets from public.mlr_campaigns where sbu = old.sbu
      union all select id, budgets from public.mlr_offers where sbu = old.sbu) x
     where exists (select 1 from jsonb_array_elements(x.budgets) b where b->>'demarc_id' = old.id);
    if v_ids is not null then raise exception 'Cannot delete: % have budget on it.', v_ids; end if;
  else
    if exists (select 1 from public.mlr_reports r, jsonb_array_elements(r.lines) l
                where r.gate = 'offline' and r.status <> 'rejected' and l->>'reg' = old.id) then
      raise exception 'Expenses were already reported on %. Close it instead of deleting.', old.id;
    end if;
  end if;
  return old;
end $$;
drop trigger if exists mlr_demarc_guard    on public.mlr_demarc;
drop trigger if exists mlr_campaigns_guard on public.mlr_campaigns;
drop trigger if exists mlr_offers_guard    on public.mlr_offers;
create trigger mlr_demarc_guard    before delete on public.mlr_demarc    for each row execute function app.mlr_reg_guard_delete();
create trigger mlr_campaigns_guard before delete on public.mlr_campaigns for each row execute function app.mlr_reg_guard_delete();
create trigger mlr_offers_guard    before delete on public.mlr_offers    for each row execute function app.mlr_reg_guard_delete();

-- ---------------------------------------------------------------- row rules
alter table public.mlr_sbus    enable row level security;
alter table public.mlr_cover   enable row level security;
alter table public.mlr_targets enable row level security;
alter table public.mlr_reports enable row level security;
alter table public.mlr_demarc    enable row level security;
alter table public.mlr_campaigns enable row level security;
alter table public.mlr_offers    enable row level security;
drop policy if exists mlr_sbus_read  on public.mlr_sbus;
drop policy if exists mlr_sbus_admin on public.mlr_sbus;
drop policy if exists mlr_cover_read  on public.mlr_cover;
drop policy if exists mlr_cover_admin on public.mlr_cover;
drop policy if exists mlr_targets_read  on public.mlr_targets;
drop policy if exists mlr_targets_admin on public.mlr_targets;
drop policy if exists mlr_reports_read  on public.mlr_reports;
drop policy if exists mlr_reports_admin on public.mlr_reports;
drop policy if exists mlr_demarc_all    on public.mlr_demarc;
drop policy if exists mlr_campaigns_all on public.mlr_campaigns;
drop policy if exists mlr_offers_all    on public.mlr_offers;
create policy mlr_demarc_all    on public.mlr_demarc    for all to authenticated using (app.mlr_reg_can(sbu)) with check (app.mlr_reg_can(sbu));
create policy mlr_campaigns_all on public.mlr_campaigns for all to authenticated using (app.mlr_reg_can(sbu)) with check (app.mlr_reg_can(sbu));
create policy mlr_offers_all    on public.mlr_offers    for all to authenticated using (app.mlr_reg_can(sbu)) with check (app.mlr_reg_can(sbu));
create policy mlr_sbus_read  on public.mlr_sbus  for select to authenticated using (true);
create policy mlr_sbus_admin on public.mlr_sbus  for all to authenticated using (app.my_role() = 'admin') with check (app.my_role() = 'admin');
create policy mlr_cover_read  on public.mlr_cover for select to authenticated using (app.my_enroll() not like 'guest:%');
create policy mlr_cover_admin on public.mlr_cover for all to authenticated using (app.my_role() = 'admin') with check (app.my_role() = 'admin');
create policy mlr_targets_read  on public.mlr_targets for select to authenticated using (app.can_see_perf(enroll));
create policy mlr_targets_admin on public.mlr_targets for all to authenticated using (app.my_role() = 'admin') with check (app.my_role() = 'admin');
create policy mlr_reports_read  on public.mlr_reports for select to authenticated using (app.mlr_can_see(gate, submitted_by, approver_enroll));
create policy mlr_reports_admin on public.mlr_reports for delete to authenticated using (app.my_role() = 'admin');
alter table public.mlr_settings enable row level security;
drop policy if exists mlr_settings_read  on public.mlr_settings;
drop policy if exists mlr_settings_admin on public.mlr_settings;
create policy mlr_settings_read  on public.mlr_settings for select to authenticated using (true);
create policy mlr_settings_admin on public.mlr_settings for update to authenticated using (app.my_role() = 'admin') with check (app.my_role() = 'admin');

-- ---------------------------------------------------------------- submit
-- p_items: [{ sbu, no_revenue, notes, lines: [{ activity, channel, spend, revenue, how, evidence }] }]   (digital, pr)
--          [{ sbu, total_sales, gp_pct, method, method_value, new_customers, romi_link, notes,
--             lines: [{ activity, kind, channel, spend, effort, months, revenue, how, evidence }] }]   (offline)
-- p_prev:  the sign-off item that was sent back for revision (resubmission), or null.
drop function if exists public.mlr_submit(date, jsonb, text);
create or replace function public.mlr_submit(p_month date, p_items jsonb, p_prev text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public, app as $$
declare
  v_me public.employees := app.me();
  v_gate text := app.mlr_gate_of(v_me.function_key);
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_month date := app.mlr_report_month();
  v_prev public.signoff_events;
  v_appr text; v_batch text := gen_random_uuid()::text; v_so text;
  v_round integer := 0; v_late boolean;
  it jsonb; ln jsonb; v_sbu text; v_seen text[] := '{}'; v_old public.mlr_reports;
  v_rev numeric; v_spend numeric; v_lrev numeric; v_lsp numeric; v_sales numeric; v_gp numeric; v_none boolean;
  v_sum text := ''; v_ev text; v_n integer := 0; v_lines jsonb; v_clean jsonb;
  v_prev_sum text;
  v_method text; v_mval numeric; v_credit numeric; v_est numeric; v_traced numeric; v_newc integer; v_link text;
  v_eff numeric; v_mo integer; v_ncn numeric;
  v_reg text; v_rt text; v_rb jsonb; v_bud numeric; v_before numeric;
  v_zs jsonb; v_zn integer; v_zact integer; v_zctl integer; v_zb integer; v_zcb numeric; v_zca numeric; v_zsum numeric;
  v_zdup integer; v_zblank integer; v_zbadact integer; v_si numeric; v_growth numeric; v_lift numeric; v_zmode text; v_zgrade text;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can submit'; end if;
  if v_gate is null then raise exception 'Only Brand, Digital and PR submit Marketing Led Revenue'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one SBU';
  end if;

  if p_prev is not null then
    select * into v_prev from public.signoff_events where id = p_prev;
    if v_prev.id is null or v_prev.owner_enroll <> v_me.enroll or v_prev.decision is distinct from 'revision'
       or coalesce(v_prev.cal_id, '') not like 'mlr:%' then
      raise exception 'This submission was not sent back to you for revision';
    end if;
    if exists (select 1 from public.signoff_events q where q.prev_id = p_prev) then
      raise exception 'This revision was already resubmitted';
    end if;
    v_batch := substr(v_prev.cal_id, 5);
    select month, round + 1 into v_month, v_round from public.mlr_reports where batch_id = v_batch limit 1;
    if v_month is null then raise exception 'The report for this revision no longer exists'; end if;
    v_appr := v_prev.signoff_enroll;
    select string_agg(sbu || ' ' || to_char(revenue, 'FM999,999,999,990'), '; ' order by sbu) into v_prev_sum
      from public.mlr_reports where batch_id = v_batch;
  else
    v_appr := app.mlr_approver(v_me.enroll);
  end if;
  if p_month is distinct from v_month then
    raise exception 'Marketing Led Revenue can only be submitted for %', to_char(v_month, 'FMMonth YYYY');
  end if;
  if v_appr is null then raise exception 'No one is set up to sign off your report — ask the System Admin'; end if;
  -- November 2026 was the first month, opened after its 1st–5th window: never marked late.
  v_late := p_prev is null and v_month >= date '2026-12-01'
            and v_today > (v_month + interval '1 month' + interval '4 days')::date;

  for it in select * from jsonb_array_elements(p_items) loop
    v_sbu := it->>'sbu';
    if v_sbu is null or not exists (select 1 from public.mlr_sbus where sbu = v_sbu and active) then
      raise exception 'Unknown SBU: %', coalesce(v_sbu, '(blank)');
    end if;
    if v_sbu = any(v_seen) then raise exception '% is listed twice', v_sbu; end if;
    v_seen := v_seen || v_sbu;
    if v_gate <> 'pr' and not exists (select 1 from public.mlr_cover where enroll = v_me.enroll and sbu = v_sbu) then
      raise exception 'You do not cover % — ask the System Admin to add it', v_sbu;
    end if;
    select * into v_old from public.mlr_reports where month = v_month and sbu = v_sbu and gate = v_gate;
    if p_prev is not null then
      if v_old.id is null or v_old.batch_id <> v_batch then raise exception '% was not part of the report sent back', v_sbu; end if;
    elsif v_old.id is not null and v_old.status <> 'rejected' then
      raise exception '% (%) for % was already submitted by %', v_sbu, app.mlr_gate_label(v_gate),
        to_char(v_month, 'FMMonth YYYY'), (select name from public.employees where enroll = v_old.submitted_by);
    end if;

    v_none := coalesce((it->>'no_revenue')::boolean, false);
    v_lines := coalesce(it->'lines', '[]'::jsonb);
    if jsonb_typeof(v_lines) <> 'array' then raise exception 'Activities for % must be a list', v_sbu; end if;
    if jsonb_array_length(v_lines) > 40 then raise exception 'At most 40 activities per SBU'; end if;
    v_rev := 0; v_spend := 0; v_clean := '[]'::jsonb;
    for ln in select * from jsonb_array_elements(v_lines) loop
      if coalesce(trim(ln->>'activity'), '') = '' then raise exception '%: every activity needs a name', v_sbu; end if;
      begin
        v_lsp := coalesce(nullif(trim(ln->>'spend'), ''), '0')::numeric;
        v_lrev := coalesce(nullif(trim(ln->>'revenue'), ''), '0')::numeric;
      exception when others then raise exception '%: spend and revenue must be numbers', v_sbu; end;
      if v_lsp < 0 or v_lrev < 0 then raise exception '%: spend and revenue cannot be negative', v_sbu; end if;
      v_eff := 0; v_mo := 1;
      if v_gate = 'offline' then
        begin
          v_eff := coalesce(nullif(trim(ln->>'effort'), ''), '0')::numeric;
          v_mo := round(coalesce(nullif(trim(ln->>'months'), ''), '1')::numeric)::integer;
        exception when others then raise exception '%: staff effort and months must be numbers', v_sbu; end;
        if v_eff < 0 then raise exception '%: staff effort cannot be negative', v_sbu; end if;
        if v_mo < 1 or v_mo > 60 then raise exception '%: months “%” keeps working must be 1 to 60', v_sbu, ln->>'activity'; end if;
        v_reg := nullif(trim(coalesce(ln->>'reg', '')), '');
        if v_reg is not null then   -- the item comes from a register: it must exist for this brand; over budget needs a reason
          v_rt := null; v_rb := null;
          select 'c', c.budgets into v_rt, v_rb from public.mlr_campaigns c where c.id = v_reg and c.sbu = v_sbu;
          if v_rt is null then select 'o', o.budgets into v_rt, v_rb from public.mlr_offers o where o.id = v_reg and o.sbu = v_sbu; end if;
          if v_rt is null then raise exception '%: “%” is not in this brand''s registers', v_sbu, ln->>'activity'; end if;
          select coalesce(sum((b->>'amount')::numeric), 0) into v_bud from jsonb_array_elements(v_rb) b;
          select coalesce(sum(coalesce(nullif(l2->>'spend', ''), '0')::numeric), 0) into v_before
            from public.mlr_reports r2, jsonb_array_elements(r2.lines) l2
           where r2.gate = 'offline' and r2.sbu = v_sbu and r2.status <> 'rejected' and r2.month < v_month and l2->>'reg' = v_reg;
          if v_bud > 0 and v_before + v_lsp > v_bud and coalesce(trim(ln->>'over_note'), '') = '' then
            raise exception '%: “%” is over its budget — write why', v_sbu, ln->>'activity';
          end if;
        elsif v_lsp + v_eff <= 0 then raise exception '%: enter the amount spent, or the staff effort value, for “%”', v_sbu, ln->>'activity'; end if;
        if coalesce(trim(ln->>'channel'), '') = '' then raise exception '%: choose the channel for “%”', v_sbu, ln->>'activity'; end if;
        if trim(ln->>'channel') in ('Digital paid ads / boosting', 'Social media organic content', 'Influencer', 'Website, SEO & e-commerce', 'PR & media coverage') then
          raise exception '%: “%” is a digital or PR channel — Digital and PR report those themselves', v_sbu, ln->>'activity';
        end if;
      end if;
      if v_lrev > 0 and coalesce(trim(ln->>'how'), '') = '' then
        raise exception '%: say how the revenue of “%” is traced', v_sbu, ln->>'activity';
      end if;
      if v_lrev > 0 and coalesce(trim(ln->>'evidence'), '') !~* '^https?://' then
        raise exception '%: add an evidence link (http…) for “%”', v_sbu, ln->>'activity';
      end if;
      if v_none and v_lrev > 0 then raise exception '%: marked “no marketing-led revenue” but an activity has revenue', v_sbu; end if;
      v_rev := v_rev + v_lrev; v_spend := v_spend + v_lsp + v_eff;
      v_ev := coalesce(v_ev, nullif(trim(ln->>'evidence'), ''));
      v_clean := v_clean || (jsonb_build_object('activity', left(trim(ln->>'activity'), 200), 'channel', left(coalesce(trim(ln->>'channel'), ''), 80),
        'spend', v_lsp, 'revenue', v_lrev, 'how', left(coalesce(trim(ln->>'how'), ''), 120), 'evidence', left(coalesce(trim(ln->>'evidence'), ''), 500))
        || case when v_gate = 'offline' then jsonb_build_object('kind', left(coalesce(trim(ln->>'kind'), ''), 60), 'effort', v_eff, 'months', v_mo,
             'zones', left(coalesce(ln->>'zones', ''), 800), 'ref', left(coalesce(trim(ln->>'ref'), ''), 60), 'reg', left(coalesce(trim(ln->>'reg'), ''), 60),
             'over_note', left(coalesce(trim(ln->>'over_note'), ''), 300))
           else '{}'::jsonb end);
    end loop;
    v_zs := '[]'::jsonb; v_si := null; v_zgrade := null; v_zmode := null; v_lift := null;
    v_method := null; v_mval := null; v_credit := null; v_est := null; v_traced := null; v_newc := null; v_link := null;
    if v_gate <> 'offline' and not v_none and v_rev <= 0 then
      raise exception '%: add the activities that brought revenue, or tick “no marketing-led revenue this month”', v_sbu;
    end if;
    if v_gate = 'offline' and lower(coalesce(trim(it->>'method'), '')) = 'direct' then
      -- Direct entry: only the Marketing Led Revenue (BDT), an evidence file link and a note; no campaigns, zones or ROMI
      v_none := false;
      if jsonb_array_length(v_lines) > 0 then raise exception '%: a direct entry has no campaign lines', v_sbu; end if;
      v_method := 'direct';
      begin v_mval := nullif(trim(it->>'method_value'), '')::numeric;
      exception when others then raise exception '%: the Marketing Led Revenue must be a number', v_sbu; end;
      if v_mval is null or v_mval < 0 then raise exception '%: enter the Marketing Led Revenue in BDT (0 or more)', v_sbu; end if;
      v_link := nullif(trim(coalesce(it->>'romi_link', '')), '');
      if v_link is null or v_link !~* '^https?://' then raise exception '%: add the evidence file link (it must start with http)', v_sbu; end if;
      if coalesce(trim(it->>'notes'), '') = '' then raise exception '%: write a note to explain how the revenue was found', v_sbu; end if;
      v_sales := null; v_gp := null; v_est := v_mval; v_traced := 0; v_rev := v_mval; v_spend := 0;
      v_ev := coalesce(v_ev, v_link);
    elsif v_gate = 'offline' and lower(coalesce(trim(it->>'method'), '')) = 'recruit' then
      -- Recruitment: A = sales of customers silent for 3 months (attributed), of which proven = above last year's pattern; B = traced leads
      -- not in A. The totals are kept in zones[0] as {recruit:true, ...}; revenue = A + B; no ROMI.
      v_none := false;
      if jsonb_array_length(v_lines) > 0 then raise exception '%: a recruitment entry has no campaign lines', v_sbu; end if;
      v_method := 'recruit';
      declare
        rc jsonb := coalesce(it->'recruit', '{}'::jsonb);
        v_rs numeric; v_rr numeric; v_ls numeric; v_lr numeric; v_exp numeric; v_prov numeric; v_tr numeric;
        v_nc integer; v_nr integer;
      begin
        begin
          v_rs := (rc->>'s')::numeric; v_rr := (rc->>'r')::numeric; v_ls := coalesce(nullif(rc->>'s_ly', '')::numeric, 0); v_lr := coalesce(nullif(rc->>'r_ly', '')::numeric, 0);
          v_nc := coalesce(nullif(rc->>'n_cust', '')::numeric, 0)::integer; v_nr := coalesce(nullif(rc->>'n_rec', '')::numeric, 0)::integer;
          v_tr := coalesce(nullif(trim(it->>'rc_traced'), '')::numeric, 0);
        exception when others then raise exception '%: the recruitment figures must be numbers', v_sbu; end;
        if v_rs is null or v_rs <= 0 then raise exception '%: no customer bought this month in the rows given', v_sbu; end if;
        if v_rr is null or v_rr < 0 or v_rr > v_rs then raise exception '%: recruited sales must be between 0 and the month''s sales', v_sbu; end if;
        if v_ls < 0 or v_lr < 0 or v_lr > v_ls then raise exception '%: last year''s recruited sales must be between 0 and last year''s sales', v_sbu; end if;
        if v_nr < 0 or v_nc < 0 or v_nr > v_nc then raise exception '%: the customer counts are not valid', v_sbu; end if;
        if v_tr < 0 then raise exception '%: traced leads must be 0 or more', v_sbu; end if;
        v_exp := case when v_ls > 0 then round(v_lr * v_rs / v_ls, 2) else 0 end;
        v_prov := case when v_ls > 0 then greatest(round(v_rr - v_exp, 2), 0) else 0 end;
        v_link := nullif(trim(coalesce(it->>'romi_link', '')), '');
        if v_link is null or v_link !~* '^https?://' then raise exception '%: add the evidence file link (it must start with http)', v_sbu; end if;
        if coalesce(trim(it->>'notes'), '') = '' then raise exception '%: write a note to say which file and months were used', v_sbu; end if;
        v_zs := jsonb_build_array(jsonb_build_object('recruit', true, 's', v_rs, 'r', v_rr, 's_ly', v_ls, 'r_ly', v_lr, 'n_cust', v_nc, 'n_rec', v_nr,
                  'expected', v_exp, 'proven', v_prov, 'traced', v_tr));
        v_sales := v_rs; v_gp := null; v_est := v_rr; v_traced := v_tr; v_rev := v_rr + v_tr; v_spend := 0; v_ev := coalesce(v_ev, v_link);
      end;
    elsif v_gate = 'offline' then
      v_none := false;
      begin
        v_sales := nullif(trim(it->>'total_sales'), '')::numeric;
        v_gp := nullif(trim(it->>'gp_pct'), '')::numeric;
      exception when others then raise exception '%: total sales and gross profit %% must be numbers', v_sbu; end;
      if v_sales is null or v_sales < 0 then raise exception '%: enter the SBU''s total sales for the month', v_sbu; end if;
      if v_gp is null or v_gp < 0 or v_gp > 100 then raise exception '%: enter gross profit %% (0–100)', v_sbu; end if;
      v_method := lower(coalesce(trim(it->>'method'), ''));
      if v_method not in ('zones', 'source', 'share', 'baseline', 'traced') then
        raise exception '%: choose how you know marketing''s part of the sales', v_sbu;
      end if;
      if v_method not in ('traced', 'zones') then
        begin v_mval := nullif(trim(it->>'method_value'), '')::numeric;
        exception when others then raise exception '%: the figure for the method must be a number', v_sbu; end;
        if v_mval is null or v_mval < 0 then
          raise exception '%: enter %', v_sbu, case v_method when 'source' then 'the sales from customers brought by offline marketing'
            when 'share' then 'the marketing share %% given by Strategic Planning' else 'the expected sales without offline marketing' end;
        end if;
      end if;
      v_traced := v_rev;
      if v_traced > v_sales then raise exception '%: revenue traced to the campaigns cannot be more than total sales', v_sbu; end if;
      select credit_pct into v_credit from public.mlr_settings where id = 1;
      v_credit := coalesce(v_credit, 60);
      if v_method = 'zones' then
        if jsonb_typeof(coalesce(it->'zones', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(it->'zones', '[]'::jsonb)) = 0 then
          raise exception '%: add your zones, each with a name', v_sbu; end if;
        if jsonb_array_length(it->'zones') > 400 then raise exception '%: at most 400 zones', v_sbu; end if;
        begin
          select coalesce(jsonb_agg(jsonb_build_object('zone', zn, 'base', b, 'actual', a, 'active', ac) order by ord), '[]'::jsonb),
                 count(*), count(*) filter (where zn = ''), count(*) - count(distinct lower(zn)), coalesce(sum(a), 0),
                 count(*) filter (where ac), count(*) filter (where not ac and b > 0),
                 coalesce(sum(b) filter (where not ac and b > 0), 0), coalesce(sum(a) filter (where not ac and b > 0), 0),
                 count(*) filter (where b <= 0), count(*) filter (where ac and b <= 0)
            into v_zs, v_zn, v_zblank, v_zdup, v_zsum, v_zact, v_zctl, v_zcb, v_zca, v_zb, v_zbadact
            from (select left(trim(coalesce(z->>'zone', '')), 80) as zn, coalesce(nullif(trim(z->>'base'), ''), '0')::numeric as b,
                         coalesce(nullif(trim(z->>'actual'), ''), '0')::numeric as a, coalesce((z->>'active')::boolean, false) as ac, ord
                    from jsonb_array_elements(it->'zones') with ordinality as t(z, ord)) q;
        exception when others then raise exception '%: zone sales must be numbers', v_sbu; end;
        if v_zblank > 0 then raise exception '%: add your zones, each with a name', v_sbu; end if;
        if v_zdup > 0 then raise exception '%: a zone name is used twice', v_sbu; end if;
        if v_zb = v_zn or v_zbadact > 0 then raise exception '%: zones need their last-year sales (same month)', v_sbu; end if;
        if abs(v_zsum - v_sales) > greatest(v_sales * 0.01, 1) then raise exception '%: the zones must add up to the SBU total sales (within 1%%)', v_sbu; end if;
        begin v_si := nullif(trim(it->>'season_idx'), '')::numeric; exception when others then raise exception '%: the seasonality index must be a number', v_sbu; end;
        if v_si is not null and (v_si < 0.5 or v_si > 2) then raise exception '%: the seasonality index must be between 0.5 and 2', v_sbu; end if;
        if v_zact > 0 and v_zctl > 0 and v_zcb > 0 then
          v_zmode := 'zones'; v_growth := v_zca / v_zcb; v_zgrade := case when v_zn >= 4 then 'B' else 'B-' end;
          select coalesce(sum((e->>'actual')::numeric - (e->>'base')::numeric * v_growth), 0) into v_lift
            from jsonb_array_elements(v_zs) e where (e->>'active')::boolean;
        else
          v_zmode := 'baseline'; v_growth := coalesce(nullif(v_si, 0), 1); v_zgrade := 'C';
          select coalesce(sum((e->>'actual')::numeric - (e->>'base')::numeric * v_growth), 0) into v_lift from jsonb_array_elements(v_zs) e;
        end if;
        v_lift := round(v_lift, 2); v_est := greatest(v_lift, 0);
      elsif v_method = 'source' then
        if v_mval > v_sales then raise exception '%: sales from marketing customers cannot be more than total sales', v_sbu; end if;
        v_est := round(v_mval * v_credit / 100, 2);
      elsif v_method = 'share' then
        if v_mval > 100 then raise exception '%: the marketing share must be 0–100%%', v_sbu; end if;
        v_est := round(v_sales * v_mval / 100, 2);
      elsif v_method = 'baseline' then
        v_est := greatest(v_sales - v_mval, 0);
      else
        v_est := 0;
      end if;
      v_rev := greatest(v_est, v_traced);
      begin v_ncn := nullif(trim(it->>'new_customers'), '')::numeric;
      exception when others then raise exception '%: new customers must be a whole number, 0 or more', v_sbu; end;
      if v_ncn is not null and (v_ncn < 0 or v_ncn <> round(v_ncn)) then raise exception '%: new customers must be a whole number, 0 or more', v_sbu; end if;
      v_newc := v_ncn::integer;
      v_link := nullif(trim(coalesce(it->>'romi_link', '')), '');
      if v_link is not null and v_link !~* '^https?://' then raise exception '%: the ROMI sheet link must start with http', v_sbu; end if;
    else
      v_sales := null;
      begin v_gp := nullif(trim(it->>'gp_pct'), '')::numeric; exception when others then v_gp := null; end;
      if v_gp is not null and (v_gp < 0 or v_gp > 100) then raise exception '%: gross profit %% must be 0–100', v_sbu; end if;
    end if;
    v_sum := v_sum || case when v_sum = '' then '' else '; ' end || v_sbu || ' ' || to_char(v_rev, 'FM999,999,999,990');
    v_n := v_n + 1;

    insert into public.mlr_reports as r (month, sbu, gate, batch_id, submitted_by, approver_enroll, status, no_revenue,
        total_sales, gp_pct, revenue, spend, lines, notes, late, round, submitted_at, decided_at, decision_note, signoff_id,
        method, method_value, credit_pct, est_revenue, traced_revenue, new_customers, romi_link,
        zones, season_idx, zone_grade, zone_mode, lift_raw)
    values (v_month, v_sbu, v_gate, v_batch, v_me.enroll, v_appr, 'pending', v_none, v_sales, v_gp, v_rev, v_spend,
        v_clean, nullif(left(trim(coalesce(it->>'notes', '')), 1000), ''), v_late, v_round, now(), null, null, null,
        v_method, v_mval, case when v_method = 'source' then v_credit end, v_est, v_traced, v_newc, left(v_link, 500),
        v_zs, case when v_method = 'zones' then v_si end, v_zgrade, v_zmode, case when v_method = 'zones' then v_lift end)
    on conflict (month, sbu, gate) do update set batch_id = excluded.batch_id, submitted_by = excluded.submitted_by,
        approver_enroll = excluded.approver_enroll, status = 'pending', no_revenue = excluded.no_revenue,
        total_sales = excluded.total_sales, gp_pct = excluded.gp_pct, revenue = excluded.revenue, spend = excluded.spend,
        lines = excluded.lines, notes = excluded.notes, method = excluded.method, method_value = excluded.method_value,
        credit_pct = excluded.credit_pct, est_revenue = excluded.est_revenue, traced_revenue = excluded.traced_revenue,
        new_customers = excluded.new_customers, romi_link = coalesce(excluded.romi_link, r.romi_link),
        zones = excluded.zones, season_idx = excluded.season_idx, zone_grade = excluded.zone_grade, zone_mode = excluded.zone_mode,
        lift_raw = excluded.lift_raw,
        late = case when p_prev is null then excluded.late else r.late end,
        round = excluded.round, submitted_at = now(), decided_at = null, decision_note = null, signoff_id = null;
  end loop;

  if p_prev is not null and exists (select 1 from public.mlr_reports where batch_id = v_batch and not (sbu = any(v_seen))) then
    raise exception 'Resubmit every SBU that was in the report sent back';
  end if;

  insert into public.signoff_events (owner_enroll, signoff_enroll, cal_id, occ_date, activity, objective, kind, status,
      note, evidence, decision, prev_id, changes)
  values (v_me.enroll, v_appr, 'mlr:' || v_batch, v_month,
      'Marketing Led Revenue — ' || to_char(v_month, 'FMMonth YYYY') || ' · ' || app.mlr_gate_label(v_gate)
        || ' · ' || array_to_string(v_seen, ', '),
      'Revenue', 'done', 'done', 'Revenue (BDT): ' || v_sum || case when v_late then ' — submitted late' else '' end,
      v_ev, 'pending', p_prev,
      case when p_prev is not null then jsonb_build_object('details', jsonb_build_object('from', v_prev_sum, 'to', v_sum)) end)
  returning id into v_so;
  update public.mlr_reports set signoff_id = v_so where batch_id = v_batch;
  return jsonb_build_object('batch_id', v_batch, 'signoff_id', v_so, 'count', v_n, 'approver', v_appr, 'late', v_late);
end $$;

-- The sign-off decision is copied onto the reports of that submission.
create or replace function app.mlr_on_decision() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if new.cal_id like 'mlr:%' and new.decision is distinct from old.decision
     and new.decision in ('approved','revision','rejected') then
    update public.mlr_reports set status = new.decision, decided_at = new.decided_at, decision_note = new.decision_note
     where signoff_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists signoff_events_mlr on public.signoff_events;
create trigger signoff_events_mlr after update of decision on public.signoff_events
  for each row execute function app.mlr_on_decision();

-- ---------------------------------------------------------------- read
-- Who has sent what for a month: one row per SBU and gate that someone covers.
-- Figures only where the caller may see them.
drop function if exists public.mlr_status(date);
create or replace function public.mlr_status(p_month date)
returns table (sbu text, label text, sort integer, gate text, status text, submitted_by text, submitter text,
               submitted_at timestamptz, late boolean, batch_id text, signoff_id text, revenue numeric, spend numeric,
               approver text, covered_by_me boolean)
language sql stable security definer set search_path = public, app as $$
  with g(gate) as (values ('offline'), ('digital'), ('pr')),
  need as (
    select s.sbu, s.label, s.sort, g.gate from public.mlr_sbus s cross join g
    where s.active and (g.gate = 'pr' or exists (select 1 from public.mlr_cover c join public.employees e on e.enroll = c.enroll
                         where c.sbu = s.sbu and e.active and e.function_key = app.mlr_fn_of_gate(g.gate))))
  select n.sbu, n.label, n.sort, n.gate, coalesce(r.status, 'missing'), r.submitted_by, se.name, r.submitted_at, r.late,
         r.batch_id, r.signoff_id,
         case when r.id is not null and app.mlr_can_see(r.gate, r.submitted_by, r.approver_enroll) then r.revenue end,
         case when r.id is not null and app.mlr_can_see(r.gate, r.submitted_by, r.approver_enroll) then r.spend end,
         ap.name,
         (app.my_fn() = app.mlr_fn_of_gate(n.gate) and (n.gate = 'pr' or exists (select 1 from public.mlr_cover c where c.enroll = app.my_enroll() and c.sbu = n.sbu)))
  from need n
  left join public.mlr_reports r on r.month = p_month and r.sbu = n.sbu and r.gate = n.gate
  left join public.employees se on se.enroll = r.submitted_by
  left join public.employees ap on ap.enroll = r.approver_enroll
  where app.my_enroll() is not null and app.my_enroll() not like 'guest:%'
     or app.my_role() = 'leadership'
  order by n.sort, n.gate
$$;

-- Each person's Marketing-Led Revenue KPI for a month (BDT), for the people the
-- caller may see (themself; Strategic Planning, admin, leadership; a lead's function).
drop function if exists public.mlr_kpi(date);
create or replace function public.mlr_kpi(p_month date)
returns table (enroll text, name text, function_key text, basis text, sbus text[], actual numeric, waiting numeric,
               target_crore numeric, achievement numeric)
language sql stable security definer set search_path = public, app as $$
  with ppl as (
    select e.enroll, e.name, e.function_key,
           case e.function_key when 'digital' then 'digital' when 'pr' then 'pr' else 'all' end as gate_rule
    from public.employees e
    where e.active and app.can_see_perf(e.enroll)
      and (exists (select 1 from public.mlr_cover c where c.enroll = e.enroll)
           or exists (select 1 from public.mlr_targets t where t.enroll = e.enroll and t.month = p_month))),
  sums as (
    select p.enroll,
           coalesce(sum(r.revenue) filter (where r.status = 'approved'), 0) as actual,
           coalesce(sum(r.revenue) filter (where r.status in ('pending','revision')), 0) as waiting
    from ppl p
    join public.mlr_cover c on c.enroll = p.enroll
    join public.mlr_reports r on r.sbu = c.sbu and r.month = p_month
                             and (p.gate_rule = 'all' or r.gate = p.gate_rule)
    group by p.enroll)
  select p.enroll, p.name, p.function_key,
         case p.gate_rule when 'digital' then 'Digital gate of their SBUs' when 'pr' then 'PR revenue of their SBUs'
              else case when p.function_key = 'brand' then 'Their brands (offline + digital + PR)' else 'Their SBUs (offline + digital + PR)' end end,
         coalesce((select array_agg(c.sbu order by s.sort) from public.mlr_cover c join public.mlr_sbus s on s.sbu = c.sbu where c.enroll = p.enroll), '{}'),
         coalesce(x.actual, 0), coalesce(x.waiting, 0), t.target_crore,
         case when t.target_crore > 0 then round(coalesce(x.actual, 0) / (t.target_crore * 10000000) * 100, 1) end
  from ppl p
  left join sums x on x.enroll = p.enroll
  left join public.mlr_targets t on t.enroll = p.enroll and t.month = p_month
  order by p.function_key, p.name
$$;

-- ---------------------------------------------------------------- ROMI sheet link (may be added after submitting)
create or replace function public.mlr_set_link(p_batch text, p_link text) returns integer
language plpgsql volatile security definer set search_path = public, app as $$
declare v_n integer; v_link text := nullif(trim(coalesce(p_link, '')), '');
begin
  if v_link is not null and v_link !~* '^https?://' then raise exception 'The link must start with http'; end if;
  update public.mlr_reports set romi_link = left(v_link, 500)
   where batch_id = p_batch and status <> 'rejected'
     and (submitted_by = app.my_enroll()
          or (app.my_fn() = app.mlr_fn_of_gate(gate) and app.my_enroll() not like 'guest:%'));
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'You cannot change this report'; end if;
  return v_n;
end $$;

-- ---------------------------------------------------------------- Offline gate ROMI for a month
-- One row per SBU with an Offline report this month or a campaign from an
-- earlier month still running. Campaign cost (spend + staff effort) is spread
-- evenly over the months it keeps working; rejected reports are left out.
-- Only for people who may see Offline figures.
drop function if exists public.mlr_offline_calc(date);
create or replace function public.mlr_offline_calc(p_month date)
returns table (sbu text, label text, report_id text, status text, submitter text, total_sales numeric, gp_pct numeric,
               method text, method_value numeric, credit_pct numeric, est_revenue numeric, zone_grade text, traced_revenue numeric,
               revenue numeric, new_customers integer, romi_link text, cost_new numeric, cost_carried numeric, cost_month numeric,
               profit numeric, romi numeric, verdict text, running jsonb)
language sql stable security definer set search_path = public, app as $$
  with camp as (
    select r.sbu, r.month as started, r.status, l->>'activity' as activity, l->>'channel' as channel, l->>'zones' as zones,
           greatest(coalesce((l->>'months')::integer, 1), 1) as months,
           (coalesce((l->>'spend')::numeric, 0) + coalesce((l->>'effort')::numeric, 0)) as cost
    from public.mlr_reports r cross join lateral jsonb_array_elements(r.lines) l
    where r.gate = 'offline' and r.status <> 'rejected' and r.month <= p_month and r.month > p_month - interval '60 months'),
  live as (
    select c.*, c.cost / c.months as per_month from camp c
    where p_month < (c.started + make_interval(months => c.months))::date),
  agg as (
    select l.sbu,
           sum(l.per_month) filter (where l.started = p_month) as cost_new,
           sum(l.per_month) filter (where l.started < p_month) as cost_carried,
           jsonb_agg(jsonb_build_object('activity', l.activity, 'channel', l.channel, 'zones', coalesce(l.zones, ''), 'started', l.started, 'months', l.months,
                     'per_month', round(l.per_month, 2), 'status', l.status) order by l.started, l.activity)
             filter (where l.started < p_month) as running
    from live l group by l.sbu),
  bar as (select coalesce((select profit_bar_pct from public.mlr_settings where id = 1), 20) as pb),
  base as (
    select s.sbu, s.label, s.sort, r.id, r.status, e.name as submitter, r.total_sales, r.gp_pct, r.method, r.method_value, r.credit_pct,
           r.est_revenue, r.zone_grade, r.traced_revenue, case when r.status = 'rejected' then null else r.revenue end as revenue, r.new_customers, r.romi_link,
           coalesce(a.cost_new, 0) as cost_new, coalesce(a.cost_carried, 0) as cost_carried, a.running
    from public.mlr_sbus s
    left join public.mlr_reports r on r.sbu = s.sbu and r.month = p_month and r.gate = 'offline'
    left join public.employees e on e.enroll = r.submitted_by
    left join agg a on a.sbu = s.sbu
    where (r.id is not null or a.sbu is not null)
      and app.mlr_can_see('offline', coalesce(r.submitted_by, ''), coalesce(r.approver_enroll, '')))
  select b.sbu, b.label, b.id, b.status, b.submitter, b.total_sales, b.gp_pct, b.method, b.method_value, b.credit_pct,
         b.est_revenue, b.zone_grade, b.traced_revenue, b.revenue, b.new_customers, b.romi_link,
         round(b.cost_new, 2), round(b.cost_carried, 2), round(b.cost_new + b.cost_carried, 2),
         round(coalesce(b.revenue, 0) * coalesce(b.gp_pct, 0) / 100, 2),
         case when b.cost_new + b.cost_carried > 0 and b.revenue is not null
              then round((coalesce(b.revenue, 0) * coalesce(b.gp_pct, 0) / 100 - (b.cost_new + b.cost_carried)) / (b.cost_new + b.cost_carried) * 100, 1) end,
         case when b.revenue is null then 'No report yet'
              when b.cost_new + b.cost_carried = 0 then 'No marketing cost'
              when (b.revenue * coalesce(b.gp_pct, 0) / 100 - (b.cost_new + b.cost_carried)) / (b.cost_new + b.cost_carried) * 100 >= (select pb from bar) then 'Profitable'
              when b.revenue * coalesce(b.gp_pct, 0) / 100 >= b.cost_new + b.cost_carried then 'Break-even'
              when b.revenue > 0 then 'Sales up, profit down' else 'Value lost' end,
         coalesce(b.running, '[]'::jsonb)
  from base b order by b.sort
$$;

-- ---------------------------------------------------------------- Google ROMI sheet export
-- The System Admin sets the key once (the sheet keeps it in its Script Properties).
create or replace function public.mlr_set_export_key(p_key text) returns boolean
language plpgsql volatile security definer set search_path = public, app as $$
begin
  if app.my_role() <> 'admin' then raise exception 'Only the System Admin can set the export key'; end if;
  if length(coalesce(p_key, '')) < 24 then raise exception 'The key must be at least 24 characters'; end if;
  insert into app.mlr_export_key (id, key_hash, created_by, created_at)
  values (1, encode(sha256(convert_to(p_key, 'UTF8')), 'hex'), app.my_enroll(), now())
  on conflict (id) do update set key_hash = excluded.key_hash, created_by = excluded.created_by, created_at = now();
  return true;
end $$;
-- The Google sheet reads every report (all statuses, with who and when) for months from p_from on.
drop function if exists public.mlr_export(text, date);
create or replace function public.mlr_export(p_key text, p_from date default '2026-11-01')
returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare h text;
begin
  select key_hash into h from app.mlr_export_key where id = 1;
  if h is null or h <> encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex') then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'reports', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'month', r.month, 'sbu', r.sbu, 'gate', r.gate, 'status', r.status, 'no_revenue', r.no_revenue,
        'total_sales', r.total_sales, 'gp_pct', r.gp_pct, 'revenue', r.revenue, 'spend', r.spend, 'lines', r.lines,
        'notes', r.notes, 'late', r.late, 'round', r.round, 'submitted_at', r.submitted_at, 'decided_at', r.decided_at,
        'decision_note', r.decision_note, 'submitted_by', r.submitted_by, 'submitter', se.name,
        'method', r.method, 'method_value', r.method_value, 'credit_pct', r.credit_pct, 'est_revenue', r.est_revenue,
        'traced_revenue', r.traced_revenue, 'new_customers', r.new_customers, 'romi_link', r.romi_link,
        'approver', ap.name) order by r.month, r.sbu, r.gate)
      from public.mlr_reports r left join public.employees se on se.enroll = r.submitted_by
      left join public.employees ap on ap.enroll = r.approver_enroll where r.month >= p_from), '[]'::jsonb),
    'cover', coalesce((select jsonb_agg(jsonb_build_object('enroll', c.enroll, 'name', e.name, 'function_key', e.function_key, 'sbu', c.sbu))
      from public.mlr_cover c join public.employees e on e.enroll = c.enroll), '[]'::jsonb),
    'targets', coalesce((select jsonb_agg(jsonb_build_object('enroll', t.enroll, 'month', t.month, 'target_crore', t.target_crore))
      from public.mlr_targets t where t.month >= p_from), '[]'::jsonb),
    'settings', (select jsonb_build_object('credit_pct', credit_pct, 'profit_bar_pct', profit_bar_pct) from public.mlr_settings where id = 1),
    'people', coalesce((select jsonb_agg(jsonb_build_object('enroll', e.enroll, 'name', e.name, 'function_key', e.function_key))
      from public.employees e where e.active), '[]'::jsonb));
end $$;

revoke all on function public.mlr_export(text, date) from public;
grant execute on function public.mlr_export(text, date) to anon, authenticated;
revoke all on function public.mlr_set_export_key(text) from public, anon;
grant execute on function public.mlr_set_export_key(text) to authenticated;
revoke all on function public.mlr_submit(date, jsonb, text) from public, anon;
grant execute on function public.mlr_submit(date, jsonb, text) to authenticated;
revoke all on function public.mlr_status(date) from public, anon;
grant execute on function public.mlr_status(date) to authenticated;
revoke all on function public.mlr_set_link(text, text) from public, anon;
grant execute on function public.mlr_set_link(text, text) to authenticated;
revoke all on function public.mlr_offline_calc(date) from public, anon;
grant execute on function public.mlr_offline_calc(date) to authenticated;
grant select, update on public.mlr_settings to authenticated;
revoke all on function public.mlr_kpi(date) from public, anon;
grant execute on function public.mlr_kpi(date) to authenticated;
grant select on public.mlr_sbus, public.mlr_cover, public.mlr_targets, public.mlr_reports to authenticated;
grant insert, update, delete on public.mlr_sbus, public.mlr_cover, public.mlr_targets to authenticated;
grant delete on public.mlr_reports to authenticated;
-- Brand registers: row rules (app.mlr_reg_can) decide which brand each person sees
grant select, insert, update, delete on public.mlr_demarc, public.mlr_campaigns, public.mlr_offers to authenticated;

drop trigger if exists mlr_reports_audit on public.mlr_reports;
create trigger mlr_reports_audit after insert or update or delete on public.mlr_reports
  for each row execute function app.audit();
