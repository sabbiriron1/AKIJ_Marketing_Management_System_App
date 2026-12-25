-- ---------------------------------------------------------------------------
-- KPI settings (one row), changed only by the System Admin in the Admin Panel:
--
--   year_start           the month the evaluation year starts in (1 = January).
--                        Quarters and the year roll-up follow it.
--   lock_previous_month  when on, people cannot send or change a KPI report for
--                        a month that has ended. Only the System Admin can.
--                        Supervisors can still approve or send a report back, and
--                        Strategic Planning can still lock and reopen. A report sent
--                        back after its month ended keeps its figure and has no
--                        deadline: the person adds the correction to the current
--                        month's report, where it counts once approved.
--
-- Run after kpi_assessments.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------

create table if not exists public.kpi_settings (
  id                  integer primary key default 1 check (id = 1),
  year_start          integer not null default 1 check (year_start between 1 and 12),
  lock_previous_month boolean not null default true,
  updated_by          text,
  updated_at          timestamptz not null default now()
);
insert into public.kpi_settings (id) values (1) on conflict (id) do nothing;

alter table public.kpi_settings enable row level security;
drop policy if exists kpiset_read on public.kpi_settings;
create policy kpiset_read on public.kpi_settings for select to authenticated using (true);

-- Only the System Admin changes the settings.
create or replace function public.kpi_settings_save(p_year_start integer, p_lock_previous_month boolean)
returns void
language plpgsql security definer set search_path = public, app as $$
begin
  if coalesce(app.my_role(), '') <> 'admin' or app.my_enroll() like 'guest:%' then
    raise exception 'Only the System Admin can change the KPI settings';
  end if;
  if p_year_start is null or p_year_start not between 1 and 12 then raise exception 'Choose the month the year starts in'; end if;
  update public.kpi_settings
     set year_start = p_year_start, lock_previous_month = coalesce(p_lock_previous_month, true),
         updated_by = app.my_enroll(), updated_at = now()
   where id = 1;
end $$;

-- Past months are closed to people: a report for a month that has ended cannot be sent or
-- changed, unless the System Admin does it or the lock is switched off. Approving, asking
-- for a revision, escalating, locking and reopening do not touch the figure, so they still work.
create or replace function app.kpi_past_month_lock() returns trigger
language plpgsql set search_path = public, app as $$
declare
  v_cur date := date_trunc('month', now() at time zone 'Asia/Dhaka')::date;
begin
  if new.month >= v_cur or not coalesce((select s.lock_previous_month from public.kpi_settings s where s.id = 1), true) then
    return new;
  end if;
  if (tg_op = 'INSERT' or new.actual is distinct from old.actual or new.submitted_at is distinct from old.submitted_at)
     and coalesce(app.my_role(), '') <> 'admin' then
    raise exception 'KPIs for a month that has ended are locked. Add the correction to this month''s report, or ask the System Admin.';
  end if;
  -- sent back after the month ended: the figure cannot change, so there is no deadline and no escalation
  if new.status = 'revision' then
    new.revision_due_at := null; new.revision_escalated_at := null; new.revision_escalated_to := null;
  end if;
  return new;
end $$;

-- Named to run after kpi_approvals_revision_clock (triggers fire in name order), so the deadline it sets is cleared.
drop trigger if exists kpi_approvals_past_month_lock on public.kpi_approvals;
drop trigger if exists kpi_approvals_zz_past_month_lock on public.kpi_approvals;
create trigger kpi_approvals_zz_past_month_lock before insert or update on public.kpi_approvals
  for each row execute function app.kpi_past_month_lock();

drop trigger if exists kpi_settings_audit on public.kpi_settings;
create trigger kpi_settings_audit after insert or update or delete on public.kpi_settings
  for each row execute function app.audit();

grant select on public.kpi_settings to authenticated;
revoke all on public.kpi_settings from anon;
revoke execute on function public.kpi_settings_save(integer, boolean) from public, anon;
grant execute on function public.kpi_settings_save(integer, boolean) to authenticated;
revoke execute on function app.kpi_past_month_lock() from public, anon, authenticated;

-- Check: the settings row, the save function and the lock are in place
select 'year_start' as item, year_start::text as detail from public.kpi_settings where id = 1
union all
select 'lock_previous_month', lock_previous_month::text from public.kpi_settings where id = 1
union all
select 'function kpi_settings_save', 'ok' from pg_proc where proname = 'kpi_settings_save'
union all
select 'trigger ' || tgname, 'ok' from pg_trigger where tgname = 'kpi_approvals_zz_past_month_lock';
