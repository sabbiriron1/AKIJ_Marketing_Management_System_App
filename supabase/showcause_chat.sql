-- ===========================================================================
-- Showcause and Chat. Run after supabase/schema.sql and people_profiles.sql.
-- Safe to run twice.
--
-- SHOWCAUSE
--   Who can send:  System Admins, the CBDO and Strategic Planning managers to anyone;
--                  a supervisor to the people who report to them, directly or further down.
--   Everyone signed in is told who received a showcause, from whom and the reason.
--   The details, the defence and the decision are read only by the person, the sender, the
--   people above them, Strategic Planning, the CBDO and the System Admin.
--   Negative mark: no reply by the deadline, or the defence was rejected. A late reply can
--   still be approved, which takes the mark away. The app takes 5 points off the MMS score
--   of the month (Dhaka) the showcause was sent, for each mark.
-- CHAT
--   Anyone on the team list can chat with anyone, one to one or in a group they create.
--   Only the members of a chat can read it. The System Admin has no special access.
--
-- The tables are written only through the functions below.
-- ===========================================================================

-- ---------------------------------------------------------------- 1. Showcause tables
create table if not exists public.showcauses (
  id          bigint generated always as identity primary key,
  reason      text not null check (char_length(btrim(reason)) between 3 and 160),
  category    text not null check (category in ('unauthorised', 'late', 'absence', 'quality', 'conduct', 'other')),
  details     text not null check (char_length(btrim(details)) between 3 and 4000),
  scope       text not null default 'people' check (scope in ('people', 'team')),
  team        text check (char_length(team) <= 80),
  due_at      timestamptz not null,
  created_by  text not null,
  created_at  timestamptz not null default now()
);
create table if not exists public.showcause_cases (
  id            bigint generated always as identity primary key,
  showcause_id  bigint not null references public.showcauses(id) on delete cascade,
  enroll        text not null references public.employees(enroll) on update cascade on delete cascade,
  status        text not null default 'waiting' check (status in ('waiting', 'replied', 'approved', 'rejected', 'withdrawn')),
  opened_at     timestamptz,
  defence       text check (char_length(defence) <= 4000),
  replied_at    timestamptz,
  decision_note text check (char_length(decision_note) <= 2000),
  decided_by    text,
  decided_at    timestamptz,
  unique (showcause_id, enroll)
);
-- the sender's mark for the defence
alter table public.showcause_cases add column if not exists score smallint;
alter table public.showcause_cases drop constraint if exists showcause_cases_score_check;
alter table public.showcause_cases add constraint showcause_cases_score_check check (score between 1 and 5);
create index if not exists showcause_cases_enroll on public.showcause_cases (enroll);
create table if not exists public.showcause_seen (
  enroll   text primary key references public.employees(enroll) on update cascade on delete cascade,
  seen_at  timestamptz not null default now()
);
alter table public.showcauses      enable row level security;
alter table public.showcause_cases enable row level security;
alter table public.showcause_seen  enable row level security;
revoke all on public.showcauses, public.showcause_cases, public.showcause_seen from anon, authenticated;

-- ---------------------------------------------------------------- 2. Who may do what
-- Signed in and on the team list (not a read-only guest).
create or replace function app.is_person() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_enroll() not like 'guest:%', false)
$$;
create or replace function app.showcause_any() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.is_person() and (m.role = 'admin' or m.function_key = 'cbdo'
         or (m.function_key = 'sp' and m.designation ~* '\mmanager\M')), false) from app.me() m
$$;
-- p_enroll reports to the signed-in person, directly or through others.
create or replace function app.showcause_under(p_enroll text) returns boolean
language sql stable security definer set search_path = public, app as $$
  with recursive up as (
    select e.supervisor_enroll as boss from public.employees e where e.enroll = p_enroll
    union
    select e.supervisor_enroll from up join public.employees e on e.enroll = up.boss
  )
  select coalesce(p_enroll <> app.my_enroll() and exists (select 1 from up where boss = app.my_enroll()), false)
$$;
create or replace function app.showcause_reads(p_enroll text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.is_person() and (p_enroll = app.my_enroll() or app.my_role() = 'admin' or app.my_fn() in ('sp', 'cbdo')
         or app.showcause_under(p_enroll)), false)
$$;
create or replace function app.showcause_reads_case(p_showcause bigint, p_enroll text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select app.showcause_reads(p_enroll)
      or exists (select 1 from public.showcauses s where s.id = p_showcause and s.created_by = app.my_enroll())
$$;
-- The negative mark.
create or replace function app.showcause_marked(p_status text, p_replied timestamptz, p_due timestamptz) returns boolean
language sql stable as $$
  select p_status = 'rejected' or (p_status = 'waiting' and now() > p_due) or (p_status = 'replied' and p_replied > p_due)
$$;

-- Live updates carry only cases the signed-in person may read.
drop policy if exists showcause_cases_read on public.showcause_cases;
create policy showcause_cases_read on public.showcause_cases for select to authenticated
  using (app.showcause_reads_case(showcause_id, enroll));
grant select on public.showcause_cases to authenticated;

-- ---------------------------------------------------------------- 3. Showcause functions
create or replace function public.showcause_send(p_reason text, p_category text, p_details text, p_due timestamptz,
                                                 p_enrolls text[], p_team text default null) returns bigint
language plpgsql security definer set search_path = public, app as $$
declare v_id bigint; v_to text[]; v_bad text;
begin
  if not app.is_person() then raise exception 'Only people on the team list can send a showcause'; end if;
  select array_agg(distinct e.enroll) into v_to from public.employees e where e.active and e.enroll = any(p_enrolls) and e.enroll <> app.my_enroll();
  if v_to is null then raise exception 'Choose at least one person'; end if;
  if not app.showcause_any() then
    select e.name into v_bad from public.employees e where e.enroll = any(v_to) and not app.showcause_under(e.enroll) limit 1;
    if v_bad is not null then raise exception 'You can send a showcause only to people who report to you. % does not.', v_bad; end if;
  end if;
  if p_due is null or p_due < now() + interval '30 minutes' then raise exception 'Give at least 30 minutes to reply'; end if;
  if p_due > now() + interval '60 days' then raise exception 'The deadline can be 60 days away at most'; end if;
  insert into public.showcauses(reason, category, details, scope, team, due_at, created_by)
  values (btrim(p_reason), p_category, btrim(p_details), case when p_team is null then 'people' else 'team' end, p_team, p_due, app.my_enroll())
  returning id into v_id;
  insert into public.showcause_cases(showcause_id, enroll) select v_id, x from unnest(v_to) x;
  return v_id;
end $$;

create or replace function public.showcause_defend(p_case bigint, p_defence text) returns void
language plpgsql security definer set search_path = public, app as $$
declare c public.showcause_cases;
begin
  select * into c from public.showcause_cases where id = p_case for update;
  if c.id is null or c.enroll is distinct from app.my_enroll() then raise exception 'Only the person who received the showcause can defend it'; end if;
  if c.status = 'withdrawn' then raise exception 'This showcause was withdrawn'; end if;
  if c.status in ('approved', 'rejected') then raise exception 'This showcause is already decided'; end if;
  if char_length(btrim(coalesce(p_defence, ''))) < 10 then raise exception 'Write your defence: at least 10 characters'; end if;
  -- the first reply decides whether it was in time; it can be corrected until the decision
  update public.showcause_cases set status = 'replied', defence = btrim(p_defence), replied_at = coalesce(replied_at, now()),
         opened_at = coalesce(opened_at, now()) where id = p_case;
end $$;

-- the version without the mark is replaced, so that only one remains
drop function if exists public.showcause_decide(bigint, boolean, text);
create or replace function public.showcause_decide(p_case bigint, p_approve boolean, p_note text default null, p_score integer default null) returns void
language plpgsql security definer set search_path = public, app as $$
declare c public.showcause_cases; v_by text;
begin
  select * into c from public.showcause_cases where id = p_case for update;
  select created_by into v_by from public.showcauses where id = c.showcause_id;
  if c.id is null or not coalesce(v_by = app.my_enroll() or app.my_role() = 'admin', false) then raise exception 'Only the sender or a System Admin can decide'; end if;
  if c.enroll = app.my_enroll() then raise exception 'You cannot decide on your own showcause'; end if;
  if c.status not in ('replied', 'approved', 'rejected') then raise exception 'There is no defence to decide on yet'; end if;
  if p_approve is null then raise exception 'Choose approve or reject'; end if;
  if p_score is not null and p_score not between 1 and 5 then raise exception 'The mark is from 1 to 5'; end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Write why you reject the defence'; end if;
  update public.showcause_cases set status = case when p_approve then 'approved' else 'rejected' end, score = coalesce(p_score, score),
         decision_note = nullif(btrim(coalesce(p_note, '')), ''), decided_by = app.my_enroll(), decided_at = now() where id = p_case;
end $$;

-- For everyone who received it, or for one person. It takes any mark away.
create or replace function public.showcause_withdraw(p_showcause bigint, p_case bigint default null) returns integer
language plpgsql security definer set search_path = public, app as $$
declare v_by text; n integer;
begin
  select created_by into v_by from public.showcauses where id = p_showcause;
  if not coalesce(v_by = app.my_enroll() or app.my_role() = 'admin', false) then raise exception 'Only the sender or a System Admin can withdraw a showcause'; end if;
  if v_by <> app.my_enroll() and exists (select 1 from public.showcause_cases where showcause_id = p_showcause and enroll = app.my_enroll() and (p_case is null or id = p_case)) then
    raise exception 'You cannot withdraw a showcause sent to you'; end if;
  update public.showcause_cases set status = 'withdrawn', decided_by = app.my_enroll(), decided_at = now()
   where showcause_id = p_showcause and status <> 'withdrawn' and (p_case is null or id = p_case);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.showcause_mark_seen(p_case bigint default null) returns void
language plpgsql security definer set search_path = public, app as $$
begin
  if not app.is_person() then return; end if;
  if p_case is not null then
    update public.showcause_cases set opened_at = now() where id = p_case and enroll = app.my_enroll() and opened_at is null;
  else
    insert into public.showcause_seen(enroll, seen_at) values (app.my_enroll(), now()) on conflict (enroll) do update set seen_at = now();
  end if;
end $$;

-- Everything the page needs in one call: the notices everyone gets, and the cases this person may read.
create or replace function public.showcause_list() returns jsonb
language sql stable security definer set search_path = public, app as $$
  select case when not app.is_person() then null else jsonb_build_object(
    'any', app.showcause_any(),
    'now', now(),
    'seen', (select seen_at from public.showcause_seen where enroll = app.my_enroll()),
    'notices', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'reason', s.reason, 'category', s.category, 'team', s.team,
         'due_at', s.due_at, 'by', s.created_by, 'at', s.created_at,
         'to', (select jsonb_agg(c.enroll order by c.enroll) from public.showcause_cases c where c.showcause_id = s.id and c.status <> 'withdrawn')) order by s.id desc)
       from public.showcauses s where s.created_at > now() - interval '60 days'
        and exists (select 1 from public.showcause_cases c where c.showcause_id = s.id and c.status <> 'withdrawn')), '[]'),
    'cases', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('reason', s.reason, 'category', s.category, 'details', s.details,
         'team', s.team, 'due_at', s.due_at, 'by', s.created_by, 'at', s.created_at,
         'month', to_char(s.created_at at time zone 'Asia/Dhaka', 'YYYY-MM'),
         'mark', app.showcause_marked(c.status, c.replied_at, s.due_at)) order by s.id desc, c.id)
       from public.showcause_cases c join public.showcauses s on s.id = c.showcause_id
      where s.created_at > now() - interval '15 months' and app.showcause_reads_case(c.showcause_id, c.enroll)), '[]')
  ) end
$$;

-- ---------------------------------------------------------------- 4. Chat tables
create table if not exists public.chat_rooms (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('direct', 'group')),
  title       text check (char_length(title) <= 80),
  pair_key    text unique,
  created_by  text not null,
  created_at  timestamptz not null default now(),
  last_at     timestamptz not null default now()
);
create table if not exists public.chat_members (
  room_id      bigint not null references public.chat_rooms(id) on delete cascade,
  enroll       text not null references public.employees(enroll) on update cascade on delete cascade,
  owner        boolean not null default false,
  joined_at    timestamptz not null default now(),
  read_id      bigint not null default 0,
  primary key (room_id, enroll)
);
create index if not exists chat_members_enroll on public.chat_members (enroll);
create table if not exists public.chat_messages (
  id          bigint generated always as identity primary key,
  room_id     bigint not null references public.chat_rooms(id) on delete cascade,
  enroll      text not null,
  kind        text not null default 'text' check (kind in ('text', 'note')),
  body        text not null check (char_length(body) <= 4000),
  reply_to    bigint references public.chat_messages(id) on delete set null,
  created_at  timestamptz not null default now(),
  edited_at   timestamptz,
  deleted_at  timestamptz
);
alter table public.chat_messages add column if not exists mentions text[];
create index if not exists chat_messages_room on public.chat_messages (room_id, id desc);
alter table public.chat_rooms    enable row level security;
alter table public.chat_members  enable row level security;
alter table public.chat_messages enable row level security;
revoke all on public.chat_rooms, public.chat_members, public.chat_messages from anon, authenticated;

create or replace function app.chat_in(p_room bigint) returns boolean
language sql stable security definer set search_path = public, app as $$
  select app.is_person() and exists (select 1 from public.chat_members m where m.room_id = p_room and m.enroll = app.my_enroll())
$$;
drop policy if exists chat_messages_read on public.chat_messages;
create policy chat_messages_read on public.chat_messages for select to authenticated using (app.chat_in(room_id));
grant select on public.chat_messages to authenticated;
drop policy if exists chat_members_read on public.chat_members;
create policy chat_members_read on public.chat_members for select to authenticated using (app.chat_in(room_id));
grant select on public.chat_members to authenticated;

-- ---------------------------------------------------------------- 5. Chat functions
create or replace function app.chat_note(p_room bigint, p_text text) returns void
language plpgsql security definer set search_path = public, app as $$
begin
  insert into public.chat_messages(room_id, enroll, kind, body) values (p_room, app.my_enroll(), 'note', left(p_text, 4000));
  update public.chat_rooms set last_at = now() where id = p_room;
end $$;
create or replace function app.chat_names(p_enrolls text[]) returns text
language sql stable security definer set search_path = public, app as $$
  select string_agg(name, ', ' order by name) from public.employees where enroll = any(p_enrolls)
$$;

create or replace function public.chat_direct(p_enroll text) returns bigint
language plpgsql security definer set search_path = public, app as $$
declare v_me text := app.my_enroll(); v_key text; v_id bigint;
begin
  if not app.is_person() then raise exception 'Only people on the team list can chat'; end if;
  if p_enroll is null or p_enroll = v_me then raise exception 'Choose another person'; end if;
  if not exists (select 1 from public.employees where enroll = p_enroll and active) then raise exception 'This person is not active'; end if;
  v_key := least(v_me, p_enroll) || ':' || greatest(v_me, p_enroll);
  insert into public.chat_rooms(kind, pair_key, created_by) values ('direct', v_key, v_me) on conflict (pair_key) do nothing;
  select id into v_id from public.chat_rooms where pair_key = v_key;
  insert into public.chat_members(room_id, enroll) values (v_id, v_me), (v_id, p_enroll) on conflict do nothing;
  return v_id;
end $$;

create or replace function public.chat_group(p_title text, p_enrolls text[]) returns bigint
language plpgsql security definer set search_path = public, app as $$
declare v_me text := app.my_enroll(); v_id bigint; v_to text[];
begin
  if not app.is_person() then raise exception 'Only people on the team list can chat'; end if;
  if char_length(btrim(coalesce(p_title, ''))) < 2 then raise exception 'Give the group a name'; end if;
  select array_agg(enroll) into v_to from public.employees where active and enroll = any(p_enrolls) and enroll <> v_me;
  if v_to is null then raise exception 'Choose at least one person'; end if;
  insert into public.chat_rooms(kind, title, created_by) values ('group', btrim(p_title), v_me) returning id into v_id;
  insert into public.chat_members(room_id, enroll, owner) select v_id, v_me, true union all select v_id, x, false from unnest(v_to) x;
  perform app.chat_note(v_id, (app.me()).name || ' created the group');
  return v_id;
end $$;

-- The person who runs the group renames it, adds and removes people. Anyone can leave.
create or replace function public.chat_group_edit(p_room bigint, p_title text default null, p_add text[] default null, p_remove text[] default null) returns void
language plpgsql security definer set search_path = public, app as $$
declare v_me text := app.my_enroll(); r public.chat_rooms; v_add text[]; v_rem text[];
begin
  select * into r from public.chat_rooms where id = p_room for update;
  if r.kind is distinct from 'group' or not app.chat_in(p_room) then raise exception 'You are not in this group'; end if;
  if p_title is null and p_add is null and p_remove = array[v_me] then
    perform app.chat_note(p_room, (app.me()).name || ' left the group');
    delete from public.chat_members where room_id = p_room and enroll = v_me;
    if not exists (select 1 from public.chat_members where room_id = p_room and owner) then
      update public.chat_members set owner = true where room_id = p_room
         and enroll = (select m.enroll from public.chat_members m join public.employees e on e.enroll = m.enroll where m.room_id = p_room order by e.active desc, m.joined_at, m.enroll limit 1);
    end if;
    return;
  end if;
  if not exists (select 1 from public.chat_members where room_id = p_room and enroll = v_me and owner) then
    raise exception 'Only the person who runs the group can change it'; end if;
  if p_title is not null and btrim(p_title) is distinct from r.title then
    if char_length(btrim(p_title)) < 2 then raise exception 'Give the group a name'; end if;
    update public.chat_rooms set title = btrim(p_title) where id = p_room;
    perform app.chat_note(p_room, (app.me()).name || ' renamed the group to "' || btrim(p_title) || '"');
  end if;
  with a as (insert into public.chat_members(room_id, enroll) select p_room, e.enroll from public.employees e where e.active and e.enroll = any(p_add)
             on conflict do nothing returning enroll) select array_agg(enroll) into v_add from a;
  if v_add is not null then perform app.chat_note(p_room, (app.me()).name || ' added ' || app.chat_names(v_add)); end if;
  with d as (delete from public.chat_members where room_id = p_room and enroll = any(p_remove) and enroll <> v_me returning enroll)
    select array_agg(enroll) into v_rem from d;
  if v_rem is not null then perform app.chat_note(p_room, (app.me()).name || ' removed ' || app.chat_names(v_rem)); end if;
end $$;

-- the people mentioned: only members of the group; '*' is everyone
create or replace function app.chat_mentions(p_room bigint, p_mentions text[]) returns text[]
language sql stable security definer set search_path = public, app as $$
  select case when '*' = any(p_mentions) then array['*'] else (select array_agg(m.enroll order by m.enroll) from public.chat_members m where m.room_id = p_room and m.enroll = any(p_mentions)) end
    from public.chat_rooms r where r.id = p_room and r.kind = 'group'
$$;

drop function if exists public.chat_send(bigint, text, bigint);
create or replace function public.chat_send(p_room bigint, p_body text, p_reply bigint default null, p_mentions text[] default null) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare m public.chat_messages;
begin
  if not app.chat_in(p_room) then raise exception 'You are not in this chat'; end if;
  if btrim(coalesce(p_body, ''), E' \n\t\r') = '' then raise exception 'Write a message first'; end if;
  if char_length(p_body) > 4000 then raise exception 'This message is too long'; end if;
  if p_reply is not null and not exists (select 1 from public.chat_messages where id = p_reply and room_id = p_room) then p_reply := null; end if;
  insert into public.chat_messages(room_id, enroll, body, reply_to, mentions) values (p_room, app.my_enroll(), btrim(p_body, E' \n\t\r'), p_reply, app.chat_mentions(p_room, p_mentions)) returning * into m;
  update public.chat_rooms set last_at = m.created_at where id = p_room;
  update public.chat_members set read_id = m.id where room_id = p_room and enroll = app.my_enroll();
  return to_jsonb(m);
end $$;

-- p_body null deletes the text; the others see "message deleted".
drop function if exists public.chat_change(bigint, text);
create or replace function public.chat_change(p_id bigint, p_body text default null, p_mentions text[] default null) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare m public.chat_messages;
begin
  select * into m from public.chat_messages where id = p_id for update;
  if m.id is null or m.kind <> 'text' or m.enroll is distinct from app.my_enroll() or not app.chat_in(m.room_id) then raise exception 'You can change only your own messages'; end if;
  if m.deleted_at is not null then raise exception 'This message was deleted'; end if;
  if p_body is null then update public.chat_messages set body = '', deleted_at = now(), mentions = null where id = p_id returning * into m;
  else
    if btrim(p_body, E' \n\t\r') = '' then raise exception 'Write a message first'; end if;
    if char_length(p_body) > 4000 then raise exception 'This message is too long'; end if;
    update public.chat_messages set body = btrim(p_body, E' \n\t\r'), edited_at = now(), mentions = app.chat_mentions(m.room_id, p_mentions) where id = p_id returning * into m;
  end if;
  return to_jsonb(m);
end $$;

-- 50 messages at a time: the newest, or the ones before p_before.
create or replace function public.chat_history(p_room bigint, p_before bigint default null) returns setof public.chat_messages
language sql stable security definer set search_path = public, app as $$
  select * from public.chat_messages where room_id = p_room and app.chat_in(p_room) and (p_before is null or id < p_before) order by id desc limit 50
$$;

create or replace function public.chat_read(p_room bigint) returns void
language sql security definer set search_path = public, app as $$
  update public.chat_members m set read_id = greatest(m.read_id, coalesce((select max(id) from public.chat_messages where room_id = p_room), 0))
   where m.room_id = p_room and m.enroll = app.my_enroll() and app.is_person()
$$;

create or replace function public.chat_list() returns jsonb
language sql stable security definer set search_path = public, app as $$
  select case when not app.is_person() then null else coalesce(jsonb_agg(x.j order by x.last_at desc), '[]') end from (
    select r.last_at, jsonb_build_object('id', r.id, 'kind', r.kind, 'title', r.title, 'last_at', r.last_at, 'owner', me.owner, 'read_id', me.read_id,
      'members', (select jsonb_agg(jsonb_build_object('e', m.enroll, 'o', m.owner, 'r', m.read_id) order by m.joined_at, m.enroll) from public.chat_members m where m.room_id = r.id),
      'last', (select jsonb_build_object('id', l.id, 'enroll', l.enroll, 'kind', l.kind, 'body', left(l.body, 140), 'at', l.created_at, 'deleted', l.deleted_at is not null, 'mentions', l.mentions)
                 from public.chat_messages l where l.room_id = r.id order by l.id desc limit 1),
      'unread', u.n, 'mention', u.m) as j
    from public.chat_members me join public.chat_rooms r on r.id = me.room_id
    cross join lateral (select count(*) as n, count(*) filter (where q.mentions && array[me.enroll, '*']) as m from public.chat_messages q
                         where q.room_id = r.id and q.id > me.read_id and q.enroll <> me.enroll and q.kind = 'text' and q.deleted_at is null) u
    where me.enroll = app.my_enroll()) x
$$;

-- ---------------------------------------------------------------- 6. Permissions, history, live updates
do $$
declare f text; t text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app') and (p.proname like 'showcause\_%' or p.proname like 'chat\_%' or (n.nspname = 'app' and p.proname = 'is_person')) loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('revoke all on function %s from authenticated', f);
  end loop;
  -- the pages call the public ones; the read rules call these three
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'public' and (p.proname like 'showcause\_%' or p.proname like 'chat\_%'))
               or (n.nspname = 'app' and p.proname in ('is_person', 'showcause_reads_case', 'chat_in')) loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach t in array array['showcauses', 'showcause_cases'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function app.audit()', t, t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['showcause_cases', 'chat_messages', 'chat_members'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- Check: who can send a showcause to anyone.
select enroll, name, designation, 'can send to anyone' as showcause
  from public.employees
 where active and (role = 'admin' or function_key = 'cbdo' or (function_key = 'sp' and designation ~* '\mmanager\M'))
 order by name;
