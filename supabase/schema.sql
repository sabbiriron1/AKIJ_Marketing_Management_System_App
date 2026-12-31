-- =====================================================================
-- AKIJ Resource Marketing Management System — Supabase schema (phase 1)
-- Sign-in + function-based access. Run once in Supabase → SQL Editor,
-- then run seed.sql. Safe to re-run: objects are created if missing and
-- policies are dropped and re-created.
--
-- Roles (see docs/LOGIN_ACCESS_PLAN.md):
--   employee   — own calendar; own function's operations
--   lead       — everything in their function, incl. team calendars
--   oversight  — Strategic Planning: reads every function; owns shared registers
--   leadership — read-only across everything (also given automatically to
--                any AKIJ company address that is not on the team list)
--   admin      — oversight rights + users & roles
--
-- Every rule below is enforced by the database (row-level security),
-- not by the web page.
-- =====================================================================

create schema if not exists app;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.employees (
  enroll        text primary key,                 -- employee ID, e.g. 569816
  name          text not null unique,             -- must match the name in the app roster
  email         text unique,                      -- work sign-in address (lower-case)
  alt_email     text,                             -- second sign-in address, e.g. Gmail (lower-case)
  role          text not null default 'employee'
                check (role in ('employee','lead','oversight','leadership','admin')),
  function_key  text not null
                check (function_key in ('sp','brand','creative','motion','digital','ooh','pr','crm','bd','cbdo')),
  designation   text,
  supervisor    text,
  active        boolean not null default true,
  updated_at    timestamptz not null default now()
);

-- Databases created before the second address existed get the column here.
alter table public.employees add column if not exists alt_email text;
-- 'cbdo' = Office of the CBDO: the head of the Marketing department, above the nine functions.
alter table public.employees drop constraint if exists employees_function_key_check;
alter table public.employees add constraint employees_function_key_check
  check (function_key in ('sp','brand','creative','motion','digital','ooh','pr','crm','bd','cbdo'));
create unique index if not exists employees_alt_email_key on public.employees (lower(alt_email));

-- One row per employee: their calendar / JD tasks (the app's state.calendar).
create table if not exists public.employee_state (
  enroll      text primary key references public.employees(enroll) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  text
);

-- Registers stored as documents.
--   function_key null  → shared register (strategy, governance, reference, martech)
--   function_key set   → register owned by that function (e.g. 'pr', 'brand')
create table if not exists public.docs (
  key           text primary key,
  function_key  text check (function_key in ('sp','brand','creative','motion','digital','ooh','pr','crm','bd')),
  data          jsonb not null default '{}'::jsonb,
  updated_at    timestamptz not null default now(),
  updated_by    text
);

-- Function operations: one row per logged item (the app's state.fnOps).
create table if not exists public.fn_ops (
  id          text primary key,
  fn          text not null check (fn in ('sp','brand','creative','motion','digital','ooh','pr','crm','bd')),
  reg         text not null,
  data        jsonb not null default '{}'::jsonb,
  created_by  text references public.employees(enroll),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  text
);
create index if not exists fn_ops_fn_idx on public.fn_ops(fn);

-- Task orders: a supervisor (or Strategic Planning) sends a task to a person.
-- One row per recipient; a send to several people shares a batch_id.
-- The recipient receives it, which puts the activity on their own calendar.
create table if not exists public.task_orders (
  id           text primary key default gen_random_uuid()::text,
  batch_id     text,
  from_enroll  text not null references public.employees(enroll),
  to_enroll    text not null references public.employees(enroll) on delete cascade,
  task         text not null,
  objective    text check (objective in ('Revenue','Market Share','Brand Equity')),
  activity     jsonb not null default '{}'::jsonb,   -- the calendar activity (dates, frequency, details, evidence…)
  status       text not null default 'sent' check (status in ('sent','received')),
  created_at   timestamptz not null default now(),
  received_at  timestamptz
);
create index if not exists task_orders_to_idx   on public.task_orders(to_enroll, status);
create index if not exists task_orders_from_idx on public.task_orders(from_enroll);

-- Sign-off events: the person doing an activity tells its sign-off person that a task
-- was received, its status changed, or it is done. A 'done' event waits for the
-- sign-off person's decision: approved, revision or rejected.
create table if not exists public.signoff_events (
  id             text primary key default gen_random_uuid()::text,
  owner_enroll   text not null references public.employees(enroll) on delete cascade,
  signoff_enroll text not null references public.employees(enroll) on delete cascade,
  cal_id         text,
  occ_date       date,                 -- the day, for a repeating activity; null = all days
  activity       text not null,
  objective      text,
  kind           text not null check (kind in ('received','status','done')),
  status         text check (status in ('not_started','in_progress','done','blocked')),
  note           text,
  evidence       text,
  created_at     timestamptz not null default now(),
  seen_at        timestamptz,          -- the sign-off person has seen it
  decision       text check (decision in ('pending','approved','revision','rejected')),
  decision_note  text,
  decided_at     timestamptz,
  owner_seen_at  timestamptz,          -- the owner has seen the decision
  check ((kind = 'done') = (decision is not null))
);
create index if not exists signoff_events_so_idx    on public.signoff_events(signoff_enroll, created_at desc);
create index if not exists signoff_events_owner_idx on public.signoff_events(owner_enroll, created_at desc);
-- Revisions: the sign-off person can tick what must be updated; the owner resubmits a new
-- 'done' item that points to the one sent back (prev_id) and lists what changed.
alter table public.signoff_events add column if not exists revision_fields text[];
alter table public.signoff_events add column if not exists prev_id text references public.signoff_events(id) on delete set null;
alter table public.signoff_events add column if not exists changes jsonb;

-- Who changed what, when. Written only by triggers; nobody can edit it.
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       text,
  actor_email text,
  tbl         text not null,
  row_key     text,
  action      text not null,
  detail      jsonb
);

-- ---------------------------------------------------------------------
-- Company-only addresses: AKIJ Resource and its sister companies. To allow
-- another company domain later, add it here (and in
-- MMS_CLOUD_CONFIG.allowedDomains in the app), then re-run this file.
-- ---------------------------------------------------------------------
create or replace function app.allowed_domains() returns text[]
language sql immutable as $$ select array[
  'akijresource.com', 'akijcement.com', 'akijessential.com', 'akijair.com',
  'akijagrofeed.com', 'akijlifecare.com', 'akijispat.com', 'akijlogistics.com',
  'akijmediplex.com', 'akijce.com', 'akijlightengineering.com', 'ibos.io'
] $$;

create or replace function app.is_company_email(p text) returns boolean
language sql immutable as $$
  select p is not null and lower(split_part(trim(p), '@', 2)) = any (app.allowed_domains())
         and position('@' in trim(p)) > 1
$$;

-- ---------------------------------------------------------------------
-- Who is signed in (helpers used by the policies)
-- ---------------------------------------------------------------------
create or replace function app.jwt_email() returns text
language sql stable as $$
  select lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', ''))
$$;

-- The signed-in person. A company address on the team list gets its own
-- record. A company address NOT on the list at all gets a read-only
-- Leadership "guest" record (enroll 'guest:<email>', no function); it has
-- no row in employees, so it can never own a calendar or a function item.
-- A listed person who has been switched off (active = false) gets nothing.
create or replace function app.me() returns public.employees
language sql stable security definer set search_path = public, app as $$
  select r from (
    select e as r, 0 as k from public.employees e
    where e.active and app.is_company_email(app.jwt_email())
      and (lower(e.email) = app.jwt_email() or lower(e.alt_email) = app.jwt_email())
    union all
    select jsonb_populate_record(null::public.employees, jsonb_build_object(
             'enroll', 'guest:' || app.jwt_email(), 'name', app.jwt_email(),
             'email', app.jwt_email(), 'role', 'leadership', 'active', true)) as r, 1 as k
    where app.is_company_email(app.jwt_email())
      and not exists (select 1 from public.employees e
                      where app.jwt_email() in (lower(e.email), lower(e.alt_email)))
  ) x order by k limit 1
$$;

create or replace function app.my_enroll() returns text
language sql stable security definer set search_path = public, app as $$ select (app.me()).enroll $$;

create or replace function app.my_role() returns text
language sql stable security definer set search_path = public, app as $$ select (app.me()).role $$;

create or replace function app.my_fn() returns text
language sql stable security definer set search_path = public, app as $$ select (app.me()).function_key $$;

-- Can read everything (Strategic oversight, leadership, admin).
create or replace function app.sees_all() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_role() in ('oversight','leadership','admin'), false)
$$;

-- Owns the shared registers (strategy, governance, reference).
create or replace function app.is_steward() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_role() in ('oversight','admin'), false)
$$;

create or replace function app.fn_of(p_enroll text) returns text
language sql stable security definer set search_path = public, app as $$
  select function_key from public.employees where enroll = p_enroll
$$;

-- A person's name without the "(title)" part, letters only, lower-case:
-- 'Apu Roy (Cluster Head of Creative)' and 'APU ROY' both give 'apuroy'.
create or replace function app.norm_name(p text) returns text
language sql immutable as $$
  select lower(regexp_replace(split_part(coalesce(p, ''), ' (', 1), '[^A-Za-z]', '', 'g'))
$$;

-- The signed-in person is the recorded supervisor of p_enroll.
create or replace function app.is_supervisor_of(p_enroll text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_enroll() not like 'guest:%' and exists (
    select 1 from public.employees t
    where t.enroll = p_enroll and t.active
      and app.norm_name(t.supervisor) <> ''
      and app.norm_name(t.supervisor) = app.norm_name((app.me()).name)), false)
$$;

-- May the signed-in person send a task order to p_enroll?
-- Strategic Planning and the CBDO: anyone active. Everyone else: only their own subordinates.
create or replace function app.can_assign_to(p_enroll text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(
    app.my_enroll() is not null and app.my_enroll() not like 'guest:%'
    and p_enroll <> app.my_enroll()
    and exists (select 1 from public.employees t where t.enroll = p_enroll and t.active)
    and (app.my_fn() in ('sp', 'cbdo') or app.is_supervisor_of(p_enroll)), false)
$$;

-- Used by the sign-in page to say "this email is not registered" before sending a link.
create or replace function public.is_registered_email(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_company_email(p_email) and exists (select 1 from public.employees
                 where active and lower(trim(p_email)) in (lower(email), lower(alt_email)))
$$;

-- The signed-in person's own record (role, function) for the app.
create or replace function public.my_profile() returns public.employees
language sql stable security definer set search_path = public, app as $$ select app.me() $$;

-- An address may belong to only one person, in either column.
create or replace function app.check_emails() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  new.email := nullif(lower(trim(new.email)), '');
  new.alt_email := nullif(lower(trim(new.alt_email)), '');
  -- The System Admin may register any address (no domain restriction);
  -- everyone else is limited to the allowed company domains.
  if not coalesce(app.my_role() = 'admin', false) then
    if (new.email is not null and not app.is_company_email(new.email))
       or (new.alt_email is not null and not app.is_company_email(new.alt_email)) then
      raise exception 'Only company addresses (%) can be registered', array_to_string(app.allowed_domains(), ', ');
    end if;
  end if;
  if new.email is not null and new.email = new.alt_email then
    raise exception 'The two sign-in addresses must be different';
  end if;
  if exists (select 1 from public.employees x where x.enroll <> new.enroll
             and (x.email in (new.email, new.alt_email) or x.alt_email in (new.email, new.alt_email))) then
    raise exception 'That email is already used by someone else';
  end if;
  return new;
end $$;
drop trigger if exists employees_emails on public.employees;
create trigger employees_emails before insert or update on public.employees
  for each row execute function app.check_emails();

-- ---------------------------------------------------------------------
-- Timestamps and audit
-- ---------------------------------------------------------------------
create or replace function app.touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if tg_table_name <> 'employees' then new.updated_by := app.my_enroll(); end if;
  return new;
end $$;

create or replace function app.audit() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  k text;
  d jsonb;
begin
  if tg_op = 'DELETE' then
    k := coalesce(to_jsonb(old) ->> 'key', to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'enroll');
    d := case when tg_table_name in ('fn_ops','employees') then to_jsonb(old) else null end;
  else
    k := coalesce(to_jsonb(new) ->> 'key', to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'enroll');
    d := case when tg_table_name in ('fn_ops','employees') then to_jsonb(new) else null end;
  end if;
  insert into public.audit_log(actor, actor_email, tbl, row_key, action, detail)
  values (app.my_enroll(), app.jwt_email(), tg_table_name, k, lower(tg_op), d);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['employees','employee_state','docs','fn_ops'] loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before insert or update on public.%I for each row execute function app.touch()', t, t);
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function app.audit()', t, t);
  end loop;
end $$;
drop trigger if exists task_orders_audit on public.task_orders;
create trigger task_orders_audit after insert or update or delete on public.task_orders
  for each row execute function app.audit();
drop trigger if exists signoff_events_audit on public.signoff_events;
create trigger signoff_events_audit after insert or update or delete on public.signoff_events
  for each row execute function app.audit();

-- Live notifications: send changes to these two tables to signed-in pages (Supabase
-- Realtime). Row security still applies, so each person only receives their own rows.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['task_orders','signoff_events'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------
alter table public.employees      enable row level security;
alter table public.employee_state enable row level security;
alter table public.docs           enable row level security;
alter table public.fn_ops         enable row level security;
alter table public.audit_log      enable row level security;

-- employees: every registered person can read the roster (names for owner /
-- sign-off lists); only admins change it.
drop policy if exists employees_read  on public.employees;
drop policy if exists employees_admin on public.employees;
create policy employees_read  on public.employees for select to authenticated
  using (app.my_enroll() is not null);
create policy employees_admin on public.employees for all to authenticated
  using (app.my_role() = 'admin') with check (app.my_role() = 'admin');

-- employee_state (calendars):
--   read  — yourself, your function team, and oversight / leadership / admin
--   write — yourself, or the lead of your function
drop policy if exists es_read   on public.employee_state;
drop policy if exists es_insert on public.employee_state;
drop policy if exists es_update on public.employee_state;
drop policy if exists es_delete on public.employee_state;
-- Strategic Planning & Analysis staff read every function's calendar (function dashboards).
create policy es_read on public.employee_state for select to authenticated using (
  enroll = app.my_enroll() or app.sees_all() or app.fn_of(enroll) = app.my_fn() or app.my_fn() = 'sp');
create policy es_insert on public.employee_state for insert to authenticated with check (
  enroll = app.my_enroll() or (app.my_role() = 'lead' and app.fn_of(enroll) = app.my_fn()));
create policy es_update on public.employee_state for update to authenticated
  using      (enroll = app.my_enroll() or (app.my_role() = 'lead' and app.fn_of(enroll) = app.my_fn()))
  with check (enroll = app.my_enroll() or (app.my_role() = 'lead' and app.fn_of(enroll) = app.my_fn()));
create policy es_delete on public.employee_state for delete to authenticated using (app.my_role() = 'admin');

-- docs:
--   shared (function_key null) — everyone registered reads; oversight / admin write
--   function-owned             — that function + oversight / leadership / admin read;
--                                members of that function write
drop policy if exists docs_read   on public.docs;
drop policy if exists docs_insert on public.docs;
drop policy if exists docs_update on public.docs;
drop policy if exists docs_delete on public.docs;
create policy docs_read on public.docs for select to authenticated using (
  app.my_enroll() is not null and (function_key is null or function_key = app.my_fn() or app.sees_all()));
create policy docs_insert on public.docs for insert to authenticated with check (
  app.my_role() = 'admin' or
  (function_key is null and (app.is_steward() or (key = 'martech' and app.my_role() = 'lead')))
  or (function_key is not null and function_key = app.my_fn() and app.my_role() <> 'leadership'));
create policy docs_update on public.docs for update to authenticated
  using (
    app.my_role() = 'admin' or
    (function_key is null and (app.is_steward() or (key = 'martech' and app.my_role() = 'lead')))
    or (function_key is not null and function_key = app.my_fn() and app.my_role() <> 'leadership'))
  with check (
    app.my_role() = 'admin' or
    (function_key is null and (app.is_steward() or (key = 'martech' and app.my_role() = 'lead')))
    or (function_key is not null and function_key = app.my_fn() and app.my_role() <> 'leadership'));
create policy docs_delete on public.docs for delete to authenticated using (app.my_role() = 'admin');

-- fn_ops (function operations):
--   read   — that function + oversight / leadership / admin
--   add    — members of that function (recorded as the creator); Strategic Planning for any function
--   change — the creator, or the lead of that function; Strategic Planning for any function
-- The System Admin can add, change and remove any function's operations and any register (docs).
-- (leadership is view-only throughout)
drop policy if exists ops_read   on public.fn_ops;
drop policy if exists ops_insert on public.fn_ops;
drop policy if exists ops_update on public.fn_ops;
drop policy if exists ops_delete on public.fn_ops;
create policy ops_read on public.fn_ops for select to authenticated using (
  app.my_enroll() is not null and (fn = app.my_fn() or app.sees_all()));
create policy ops_insert on public.fn_ops for insert to authenticated with check (
  (fn = app.my_fn() or app.my_fn() = 'sp' or app.my_role() = 'admin') and created_by = app.my_enroll() and app.my_role() <> 'leadership');
create policy ops_update on public.fn_ops for update to authenticated
  using      ((fn = app.my_fn() and (created_by = app.my_enroll() or app.my_role() = 'lead'))
              or (app.my_fn() = 'sp' and app.my_role() <> 'leadership') or app.my_role() = 'admin')
  with check ((fn = app.my_fn() and (created_by = app.my_enroll() or app.my_role() = 'lead'))
              or (app.my_fn() = 'sp' and app.my_role() <> 'leadership') or app.my_role() = 'admin');
create policy ops_delete on public.fn_ops for delete to authenticated using (
  (fn = app.my_fn() and (created_by = app.my_enroll() or app.my_role() = 'lead'))
  or (app.my_fn() = 'sp' and app.my_role() <> 'leadership') or app.my_role() = 'admin');

-- audit_log: oversight and admin read; nobody writes directly.
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated using (app.is_steward());

-- task_orders:
--   read     — the sender, the recipient, and oversight / leadership / admin
--   send     — to your own subordinates; Strategic Planning to anyone
--   receive  — only the recipient, through public.receive_task_order()
--   withdraw — the sender while still unreceived; the admin any time
alter table public.task_orders enable row level security;
drop policy if exists to_read     on public.task_orders;
drop policy if exists to_insert   on public.task_orders;
drop policy if exists to_withdraw on public.task_orders;
create policy to_read on public.task_orders for select to authenticated using (
  from_enroll = app.my_enroll() or to_enroll = app.my_enroll() or app.sees_all());
create policy to_insert on public.task_orders for insert to authenticated with check (
  from_enroll = app.my_enroll() and status = 'sent' and received_at is null and app.can_assign_to(to_enroll));
create policy to_withdraw on public.task_orders for delete to authenticated using (
  (from_enroll = app.my_enroll() and status = 'sent') or app.my_role() = 'admin');

-- signoff_events:
--   read    — the owner, the sign-off person, and oversight / leadership / admin
--   create  — only about your own work, to another active person, as new and undecided
--   decide  — the sign-off person, or a System Admin on their behalf, through public.signoff_decide()
--   seen    — each side marks its own copy, through public.signoff_mark_seen()
--   resubmit — a new 'done' item answering your own item that was sent back for revision, once
alter table public.signoff_events enable row level security;
drop policy if exists so_read   on public.signoff_events;
drop policy if exists so_insert on public.signoff_events;
drop policy if exists so_delete on public.signoff_events;
create policy so_read on public.signoff_events for select to authenticated using (
  owner_enroll = app.my_enroll() or signoff_enroll = app.my_enroll() or app.sees_all());
create policy so_insert on public.signoff_events for insert to authenticated with check (
  owner_enroll = app.my_enroll() and app.my_enroll() not like 'guest:%'
  and signoff_enroll <> owner_enroll
  and exists (select 1 from public.employees t where t.enroll = signoff_enroll and t.active)
  and seen_at is null and decided_at is null and decision_note is null and owner_seen_at is null
  and (decision is null or decision = 'pending') and revision_fields is null
  and (prev_id is null or (kind = 'done'
       and exists (select 1 from public.signoff_events p where p.id = signoff_events.prev_id
                   and p.owner_enroll = app.my_enroll() and p.signoff_enroll = signoff_events.signoff_enroll
                   and p.decision = 'revision')
       and not exists (select 1 from public.signoff_events q where q.prev_id = signoff_events.prev_id))));
create policy so_delete on public.signoff_events for delete to authenticated using (app.my_role() = 'admin');

-- The sign-off person approves, sends back for revision (optionally ticking what must be
-- updated), or rejects 'done' items. A System Admin may do the same for anyone's item except
-- their own; the decision note then says who decided and on whose behalf.
drop function if exists public.signoff_decide(text[], text, text);
create or replace function public.signoff_decide(p_ids text[], p_decision text, p_note text default null, p_fields text[] default null)
returns integer language plpgsql volatile security definer set search_path = public, app as $$
declare
  n integer;
  v_admin boolean := coalesce(app.my_role() = 'admin', false);
  v_by text := case p_decision when 'approved' then 'Approved' when 'revision' then 'Sent back' else 'Rejected' end
               || ' by ' || coalesce((app.me()).name, '') || ' (System Admin) on behalf of ';
begin
  if p_decision not in ('approved','revision','rejected') then raise exception 'Unknown decision'; end if;
  if p_fields is not null and not (p_fields <@ array['note','evidence','details','hours','objective']) then
    raise exception 'Unknown field to update';
  end if;
  update public.signoff_events s
     set decision = p_decision,
         decision_note = case when s.signoff_enroll = app.my_enroll() then nullif(trim(p_note), '')
           else v_by || (select e.name from public.employees e where e.enroll = s.signoff_enroll) || coalesce(': ' || nullif(trim(p_note), ''), '') end,
         decided_at = now(),
         revision_fields = case when p_decision = 'revision' then nullif(p_fields, '{}') end,
         seen_at = coalesce(s.seen_at, now()), owner_seen_at = null
   where s.id = any(p_ids) and s.kind = 'done' and s.decision = 'pending'
     and (s.signoff_enroll = app.my_enroll() or (v_admin and s.owner_enroll <> app.my_enroll()));
  get diagnostics n = row_count;
  return n;
end $$;

-- Mark items as seen: the sign-off person's notices, or the owner's decisions.
create or replace function public.signoff_mark_seen(p_ids text[]) returns integer
language plpgsql volatile security definer set search_path = public, app as $$
declare a integer; b integer;
begin
  update public.signoff_events set seen_at = now()
   where id = any(p_ids) and signoff_enroll = app.my_enroll() and seen_at is null and kind <> 'done';
  get diagnostics a = row_count;
  update public.signoff_events set owner_seen_at = now()
   where id = any(p_ids) and owner_enroll = app.my_enroll() and decision in ('approved','revision','rejected') and owner_seen_at is null;
  get diagnostics b = row_count;
  return a + b;
end $$;

-- The recipient marks an order received (no other change is possible).
create or replace function public.receive_task_order(p_id text) returns public.task_orders
language sql volatile security definer set search_path = public, app as $$
  update public.task_orders set status = 'received', received_at = now()
  where id = p_id and to_enroll = app.my_enroll() and status = 'sent'
  returning *
$$;

-- ---------------------------------------------------------------------
-- Grants (Supabase roles). Anonymous visitors get nothing except the
-- "is this email registered?" check on the sign-in page.
-- ---------------------------------------------------------------------
grant usage on schema app to authenticated;
grant execute on all functions in schema app to authenticated;
grant select, insert, update, delete on public.employees, public.employee_state, public.docs, public.fn_ops to authenticated;
grant select on public.audit_log to authenticated;
grant select, insert, delete on public.task_orders to authenticated;
revoke all on public.task_orders from anon;
revoke execute on function public.receive_task_order(text) from public, anon;
grant execute on function public.receive_task_order(text) to authenticated;
grant select, insert, delete on public.signoff_events to authenticated;
revoke all on public.signoff_events from anon;
revoke execute on function public.signoff_decide(text[], text, text, text[]) from public, anon;
revoke execute on function public.signoff_mark_seen(text[]) from public, anon;
grant execute on function public.signoff_decide(text[], text, text, text[]) to authenticated;
grant execute on function public.signoff_mark_seen(text[]) to authenticated;
revoke all on public.employees, public.employee_state, public.docs, public.fn_ops, public.audit_log from anon;
grant execute on function public.is_registered_email(text) to anon, authenticated;
grant execute on function public.my_profile() to authenticated;

-- ---------------------------------------------------------------------
-- Optional, recommended: stop non-company addresses from even creating a
-- sign-in account (password or Google). Switch it on in
-- Supabase → Authentication → Hooks → "Before User Created" → Postgres
-- function → public.hook_before_user_created.
-- ---------------------------------------------------------------------
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  em text := lower(trim(coalesce(event -> 'user' ->> 'email', '')));
begin
  if not app.is_company_email(em) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403,
      'message', 'Only AKIJ company email accounts can use the Marketing Management System.'));
  end if;
  -- Company addresses not on the team list may sign up: they get the
  -- read-only Leadership view (see app.me()).
  return '{}'::jsonb;
end $$;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema public, app to supabase_auth_admin;
    grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
    grant execute on all functions in schema app to supabase_auth_admin;
  end if;
end $$;
-- ---------------------------------------------------------------------
-- People scorecard: effectiveness & efficiency.
-- perf_baseline holds each person's score from the manpower audit (average of the
-- three raters). The live score is worked out in the app from activities, sign-offs
-- and task orders; perf_stats() gives the sign-off and task-order counts.
-- Who may see a person's scores: the person, oversight / admin, leadership on the
-- team list (not unlisted company addresses), and a Function Lead for their function.
-- ---------------------------------------------------------------------
create table if not exists public.perf_baseline (
  enroll      text primary key references public.employees(enroll) on delete cascade,
  eff         numeric(5,2) not null check (eff between 0 and 50),     -- effectiveness /50
  effi        numeric(5,2) not null check (effi between 0 and 50),    -- efficiency /50
  composite   numeric(5,2) not null check (composite between 0 and 100),
  raters      jsonb,                                                  -- each rater's reading
  source      text,
  updated_at  timestamptz not null default now()
);
alter table public.perf_baseline enable row level security;

create or replace function app.can_see_perf(p_enroll text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(
    p_enroll = app.my_enroll()
    or app.my_role() in ('oversight','admin')
    or (app.my_role() = 'leadership' and app.my_enroll() not like 'guest:%')
    or (app.my_role() = 'lead' and app.fn_of(p_enroll) = app.my_fn()), false)
$$;

drop policy if exists pb_read  on public.perf_baseline;
drop policy if exists pb_write on public.perf_baseline;
create policy pb_read  on public.perf_baseline for select to authenticated using (app.can_see_perf(enroll));
create policy pb_write on public.perf_baseline for all to authenticated
  using (app.my_role() = 'admin') with check (app.my_role() = 'admin');

-- Sign-off and task-order counts for a period, per person the caller may see.
drop function if exists public.perf_stats(date, date);
create or replace function public.perf_stats(p_from date, p_to date)
returns table (enroll text, approved integer, first_decided integer, first_ok integer,
               revisions integer, revisions_fast integer, orders integer, orders_fast integer,
               orders_open integer)
language sql stable security definer set search_path = public, app as $$
  with ppl as (select e.enroll from public.employees e where e.active
               and (app.can_see_perf(e.enroll) or app.my_fn() = 'sp')),
  so as (
    select s.* from public.signoff_events s join ppl on ppl.enroll = s.owner_enroll
    where s.kind = 'done' and coalesce(s.occ_date, s.created_at::date) between p_from and p_to),
  od as (
    select t.* from public.task_orders t join ppl on ppl.enroll = t.to_enroll
    where t.created_at::date between p_from and p_to)
  select ppl.enroll,
    (select count(*) from so where so.owner_enroll = ppl.enroll and so.decision = 'approved')::int,
    (select count(*) from so where so.owner_enroll = ppl.enroll and so.prev_id is null and so.decision <> 'pending')::int,
    (select count(*) from so where so.owner_enroll = ppl.enroll and so.prev_id is null and so.decision = 'approved')::int,
    (select count(*) from so where so.owner_enroll = ppl.enroll and so.decision = 'revision')::int,
    (select count(*) from so where so.owner_enroll = ppl.enroll and so.decision = 'revision'
       and exists (select 1 from public.signoff_events r where r.prev_id = so.id
                   and r.created_at <= so.decided_at + interval '3 days'))::int,
    (select count(*) from od where od.to_enroll = ppl.enroll)::int,
    (select count(*) from od where od.to_enroll = ppl.enroll and od.received_at is not null
       and od.received_at <= od.created_at + interval '2 days')::int,
    (select count(*) from od where od.to_enroll = ppl.enroll and od.received_at is null)::int
  from ppl
$$;

grant select on public.perf_baseline to authenticated;
grant insert, update, delete on public.perf_baseline to authenticated;
revoke all on public.perf_baseline from anon;
revoke execute on function public.perf_stats(date, date) from public, anon;
grant execute on function public.perf_stats(date, date) to authenticated;
revoke execute on function app.can_see_perf(text) from public, anon;
grant execute on function app.can_see_perf(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Start day in the app: the day a person first signs in (signs up). The
-- People Scorecard counts nothing before it. Set once, by the person's own
-- first sign-in (Bangladesh date); never moved later.
-- ---------------------------------------------------------------------------
alter table public.employees add column if not exists joined_on date;

create or replace function public.mark_joined() returns date
language plpgsql security definer set search_path = public, app as $$
declare v_enroll text := (app.me()).enroll; v_day date;
begin
  if v_enroll is null or v_enroll like 'guest:%' then return null; end if;
  update public.employees set joined_on = (now() at time zone 'Asia/Dhaka')::date
   where enroll = v_enroll and joined_on is null;
  select joined_on into v_day from public.employees where enroll = v_enroll;
  return v_day;
end $$;
revoke execute on function public.mark_joined() from public, anon;
grant execute on function public.mark_joined() to authenticated;

-- ---------------------------------------------------------------------------
-- Leave: a person asks for leave (today or a date range); it goes to their
-- recorded supervisor (or, with none on file, to the System Admin). Approved
-- leave days are marked in the person's calendar and are not counted in the
-- People Scorecard. All changes go through the functions below.
-- ---------------------------------------------------------------------------
create table if not exists public.leave_requests (
  id              text primary key default gen_random_uuid()::text,
  enroll          text not null references public.employees(enroll) on delete cascade,
  approver_enroll text references public.employees(enroll) on delete set null,  -- null = System Admin
  from_date       date not null,
  to_date         date not null,
  reason          text,
  status          text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decided_by      text,
  decided_at      timestamptz,
  decision_note   text,
  owner_seen_at   timestamptz,
  created_at      timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists leave_requests_enroll on public.leave_requests (enroll);
create index if not exists leave_requests_approver on public.leave_requests (approver_enroll);
alter table public.leave_requests enable row level security;

drop policy if exists lr_read on public.leave_requests;
create policy lr_read on public.leave_requests for select to authenticated using (
  enroll = app.my_enroll() or approver_enroll = app.my_enroll() or app.my_role() = 'admin'
  or app.is_supervisor_of(enroll)
  or (status = 'approved' and (app.can_see_perf(enroll) or app.my_fn() = 'sp')));

create or replace function public.leave_request(p_from date, p_to date, p_reason text default null)
returns public.leave_requests
language plpgsql security definer set search_path = public, app as $$
declare v_me public.employees := app.me(); v_today date := (now() at time zone 'Asia/Dhaka')::date;
        v_appr text; r public.leave_requests;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can ask for leave'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a valid date range'; end if;
  if p_from < v_today - 7 then raise exception 'Leave can start at most 7 days back'; end if;
  if p_to - p_from > 60 then raise exception 'One request can cover at most 60 days'; end if;
  if exists (select 1 from public.leave_requests l where l.enroll = v_me.enroll and l.status in ('pending','approved')
             and l.from_date <= p_to and l.to_date >= p_from) then
    raise exception 'You already have leave asked for or approved on some of these days';
  end if;
  select s.enroll into v_appr from public.employees s
   where s.active and s.enroll <> v_me.enroll and app.norm_name(v_me.supervisor) <> ''
     and app.norm_name(s.name) = app.norm_name(v_me.supervisor)
   limit 1;
  insert into public.leave_requests(enroll, approver_enroll, from_date, to_date, reason)
  values (v_me.enroll, v_appr, p_from, p_to, nullif(trim(coalesce(p_reason, '')), ''))
  returning * into r;
  return r;
end $$;

-- The approver (or the System Admin) approves or rejects pending requests.
create or replace function public.leave_decide(p_ids text[], p_decision text, p_note text default null)
returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  if p_decision not in ('approved','rejected') then raise exception 'Unknown decision'; end if;
  update public.leave_requests l
     set status = p_decision, decided_by = app.my_enroll(), decided_at = now(),
         decision_note = nullif(trim(coalesce(p_note, '')), ''), owner_seen_at = null
   where l.id = any(p_ids) and l.status = 'pending' and l.enroll <> app.my_enroll()
     and (l.approver_enroll = app.my_enroll() or app.my_role() = 'admin');
  get diagnostics n = row_count;
  return n;
end $$;

-- The person withdraws a request that is still pending, or approved leave that has not started.
create or replace function public.leave_cancel(p_id text) returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  update public.leave_requests set status = 'cancelled', decided_at = now()
   where id = p_id and enroll = app.my_enroll()
     and (status = 'pending' or (status = 'approved' and from_date > (now() at time zone 'Asia/Dhaka')::date));
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.leave_mark_seen(p_ids text[]) returns integer
language plpgsql security definer set search_path = public, app as $$
declare n integer;
begin
  update public.leave_requests set owner_seen_at = now()
   where id = any(p_ids) and enroll = app.my_enroll() and owner_seen_at is null and status in ('approved','rejected');
  get diagnostics n = row_count;
  return n;
end $$;

drop trigger if exists leave_requests_audit on public.leave_requests;
create trigger leave_requests_audit after insert or update or delete on public.leave_requests
  for each row execute function app.audit();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'leave_requests') then
    alter publication supabase_realtime add table public.leave_requests;
  end if;
end $$;

grant select on public.leave_requests to authenticated;
revoke all on public.leave_requests from anon;
revoke execute on function public.leave_request(date, date, text) from public, anon;
revoke execute on function public.leave_decide(text[], text, text) from public, anon;
revoke execute on function public.leave_cancel(text) from public, anon;
revoke execute on function public.leave_mark_seen(text[]) from public, anon;
grant execute on function public.leave_request(date, date, text) to authenticated;
grant execute on function public.leave_decide(text[], text, text) to authenticated;
grant execute on function public.leave_cancel(text) to authenticated;
grant execute on function public.leave_mark_seen(text[]) to authenticated;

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
