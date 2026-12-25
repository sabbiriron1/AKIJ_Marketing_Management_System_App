-- ---------------------------------------------------------------------------
-- Meetings (meetings.js). Anyone signed in can call a meeting with anyone:
-- whole functions and/or individual people. Like task orders, there is one
-- row per invited person; the rows of one meeting share a meeting_id.
-- An online meeting carries a Google Meet or Zoom link; an offline one its room and place. The invite goes straight
-- into the invited person's calendar; they accept or decline it, and the
-- organiser can cancel it for everyone.
-- Run after schema.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------
create table if not exists public.meeting_invites (
  id            text primary key default gen_random_uuid()::text,
  meeting_id    text not null,
  from_enroll   text not null references public.employees(enroll),
  to_enroll     text not null references public.employees(enroll) on delete cascade,
  title         text not null check (char_length(trim(title)) between 2 and 200),
  link          text check (link ~* '^https://(meet\.google\.com/|([a-z0-9-]+\.)*zoom\.us/)'),
  meet_date     date not null,
  meet_time     text not null check (meet_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  hours         numeric not null default 1 check (hours > 0 and hours <= 12),
  agenda        text check (char_length(agenda) <= 2000),
  attendees     jsonb not null default '[]'::jsonb,       -- names of everyone invited, for display
  status        text not null default 'invited' check (status in ('invited','accepted','declined','cancelled')),
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  unique (meeting_id, to_enroll)
);
-- Online or offline (added later, so existing databases get the columns too).
-- Meetings saved before this are online: they all have a link.
alter table public.meeting_invites add column if not exists mode  text not null default 'online';
alter table public.meeting_invites add column if not exists room  text;
alter table public.meeting_invites add column if not exists place text;
alter table public.meeting_invites alter column link drop not null;
alter table public.meeting_invites drop constraint if exists meeting_invites_where;
alter table public.meeting_invites add constraint meeting_invites_where check (
  (mode = 'online' and link is not null)
  or (mode = 'offline' and link is null
      and char_length(trim(coalesce(room, '')))  between 1 and 120
      and char_length(trim(coalesce(place, ''))) between 1 and 200));

create index if not exists meeting_invites_to   on public.meeting_invites (to_enroll, status);
create index if not exists meeting_invites_from on public.meeting_invites (from_enroll);
create index if not exists meeting_invites_mid  on public.meeting_invites (meeting_id);

-- Rules:
--   read    — the organiser, the invited person, and oversight / leadership / admin
--   invite  — anyone signed in (not a guest), to any other active employee, as a new invite
--   respond — only the invited person, through public.meeting_respond()
--   cancel  — only the organiser, through public.meeting_cancel()
alter table public.meeting_invites enable row level security;
drop policy if exists mi_read   on public.meeting_invites;
drop policy if exists mi_insert on public.meeting_invites;
create policy mi_read on public.meeting_invites for select to authenticated using (
  from_enroll = app.my_enroll() or to_enroll = app.my_enroll() or app.sees_all());
create policy mi_insert on public.meeting_invites for insert to authenticated with check (
  from_enroll = app.my_enroll() and app.my_enroll() not like 'guest:%'
  and to_enroll <> from_enroll
  and exists (select 1 from public.employees t where t.enroll = to_enroll and t.active)
  and status = 'invited' and responded_at is null);

create or replace function public.meeting_respond(p_id text, p_status text) returns public.meeting_invites
language sql volatile security definer set search_path = public, app as $$
  update public.meeting_invites set status = p_status, responded_at = now()
  where id = p_id and to_enroll = app.my_enroll() and status <> 'cancelled'
    and p_status in ('accepted', 'declined')
  returning *
$$;
create or replace function public.meeting_cancel(p_meeting_id text) returns integer
language plpgsql volatile security definer set search_path = public, app as $$
declare n integer;
begin
  update public.meeting_invites set status = 'cancelled', responded_at = now()
  where meeting_id = p_meeting_id and from_enroll = app.my_enroll() and status <> 'cancelled';
  get diagnostics n = row_count;
  return n;
end $$;

grant select, insert on public.meeting_invites to authenticated;
revoke all on public.meeting_invites from anon;
revoke execute on function public.meeting_respond(text, text) from public, anon;
revoke execute on function public.meeting_cancel(text) from public, anon;
grant execute on function public.meeting_respond(text, text) to authenticated;
grant execute on function public.meeting_cancel(text) to authenticated;

drop trigger if exists meeting_invites_audit on public.meeting_invites;
create trigger meeting_invites_audit after insert or update or delete on public.meeting_invites
  for each row execute function app.audit();

-- Live notifications (Supabase Realtime); row security still decides who gets what.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'meeting_invites') then
    alter publication supabase_realtime add table public.meeting_invites;
  end if;
end $$;

-- the web API picks up the new columns at once
notify pgrst, 'reload schema';

-- Check: the two rules are in place
select policyname, cmd from pg_policies where tablename = 'meeting_invites' order by policyname;
