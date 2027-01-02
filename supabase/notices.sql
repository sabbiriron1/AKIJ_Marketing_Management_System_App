-- ===========================================================================
-- Email Center: custom notices to everyone, whole functions or chosen employees.
-- Run once in Supabase after people_profiles.sql and kpi_approvals.sql. Safe to run twice.
--   * notices:    one notice (title, message, who it was meant for)
--   * notice_to:  one row for each person (opened, reminded)
-- Who can send, the same as Assign task: System Admin, Strategic Planning and the CBDO to anyone;
-- a supervisor to the people who report to them. Everything goes through the functions below;
-- the pages cannot write to the tables. A person reads only the notices sent to them.
-- ===========================================================================
begin;
create table if not exists public.notices (
  id            bigint generated always as identity primary key,
  title         text not null check (char_length(title) between 2 and 120),
  body          text not null check (char_length(body) between 1 and 3000),
  audience      jsonb not null default '{}'::jsonb,
  created_by    text references public.employees(enroll) on delete set null,
  created_at    timestamptz not null default now(),
  withdrawn_at  timestamptz
);
create index if not exists notices_sender on public.notices (created_by, created_at);
create table if not exists public.notice_to (
  notice_id    bigint not null references public.notices(id) on delete cascade,
  enroll       text not null references public.employees(enroll) on delete cascade,
  seen_at      timestamptz,
  reminded_at  timestamptz,
  primary key (notice_id, enroll)
);
create index if not exists notice_to_enroll on public.notice_to (enroll, notice_id desc);
alter table public.notices   enable row level security;
alter table public.notice_to enable row level security;
revoke all on public.notices, public.notice_to from anon, authenticated;
-- the live connection needs to read a person's own row; the notice itself comes from notice_list()
grant select on public.notice_to to authenticated;
drop policy if exists notice_to_own on public.notice_to;
create policy notice_to_own on public.notice_to for select to authenticated using (enroll = (select app.my_enroll()));

-- 'all', 'team' (only the people who report to this person) or null (cannot send)
create or replace function app.notice_reach() returns text
language sql stable security definer set search_path = public, app as $$
  select case when m.enroll is null or m.enroll like 'guest:%' then null
              when m.role = 'admin' or m.function_key in ('sp', 'cbdo') then 'all'
              when exists (select 1 from public.employees e where e.active and e.supervisor_enroll = m.enroll and e.enroll <> m.enroll) then 'team' end
    from (select (app.me()).*) m
$$;

create or replace function public.notice_send(p_title text, p_body text, p_all boolean default false, p_fns text[] default null, p_people text[] default null) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v_me text := app.my_enroll(); v_reach text := app.notice_reach(); v_id bigint; v_n int; v_to text[];
begin
  if v_reach is null then raise exception 'You cannot send notices'; end if;
  p_title := btrim(coalesce(p_title, '')); p_body := btrim(coalesce(p_body, ''), E' \n\t\r');
  if char_length(p_title) < 2 then raise exception 'Write a title'; end if;
  if char_length(p_title) > 120 then raise exception 'The title can have 120 characters at most'; end if;
  if p_body = '' then raise exception 'Write the message'; end if;
  if char_length(p_body) > 3000 then raise exception 'The message can have 3,000 characters at most'; end if;
  perform pg_advisory_xact_lock(hashtext('notice:' || v_me));
  if (select count(*) from public.notices where created_by = v_me and created_at > now() - interval '1 day') >= 30 then raise exception 'You can send 30 notices a day'; end if;
  select array_agg(e.enroll) into v_to from public.employees e
   where e.active and e.enroll <> v_me and e.enroll not like 'guest:%'
     and (v_reach = 'all' or e.supervisor_enroll = v_me)
     and (coalesce(p_all, false) or e.function_key = any(p_fns) or e.enroll = any(p_people));
  if v_to is null then raise exception 'Choose at least one person or function'; end if;
  insert into public.notices(title, body, audience, created_by)
    values (p_title, p_body, case when p_all then '{"all": true}'::jsonb else jsonb_build_object('fns', coalesce(to_jsonb(p_fns), '[]'), 'people', coalesce(to_jsonb(p_people), '[]')) end, v_me)
    returning id into v_id;
  insert into public.notice_to(notice_id, enroll) select v_id, x from unnest(v_to) x;
  get diagnostics v_n = row_count;
  return jsonb_build_object('id', v_id, 'n', v_n);
end $$;

-- the notices sent to the signed-in person, newest first, and whether they can send
create or replace function public.notice_list() returns jsonb
language sql stable security definer set search_path = public, app as $$
  select jsonb_build_object('reach', app.notice_reach(), 'mine', coalesce((select jsonb_agg(x.j order by x.id desc) from (
    select n.id, jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'by', n.created_by, 'at', n.created_at, 'seen_at', t.seen_at, 'reminded_at', t.reminded_at) as j
      from public.notice_to t join public.notices n on n.id = t.notice_id
     where t.enroll = app.my_enroll() and n.withdrawn_at is null order by n.id desc limit 50) x), '[]'))
$$;

-- a sender sees their own notices and who opened them; the System Admin sees everyone's
create or replace function public.notice_sent() returns jsonb
language sql stable security definer set search_path = public, app as $$
  select case when app.notice_reach() is null then '[]'::jsonb else coalesce((select jsonb_agg(x.j order by x.id desc) from (
    select n.id, to_jsonb(n) || jsonb_build_object('to', (select jsonb_agg(jsonb_build_object('e', t.enroll, 's', t.seen_at, 'r', t.reminded_at) order by t.enroll) from public.notice_to t where t.notice_id = n.id)) as j
      from public.notices n where n.created_by = app.my_enroll() or app.my_role() = 'admin' order by n.id desc limit 50) x), '[]') end
$$;

create or replace function public.notice_seen(p_ids bigint[]) returns void
language sql security definer set search_path = public, app as $$
  update public.notice_to set seen_at = now()
   where enroll = app.my_enroll() and notice_id = any(p_ids) and (seen_at is null or reminded_at > seen_at)
$$;

-- remind: only the people who have not opened it, once an hour at most. withdraw: it leaves everyone's page.
create or replace function public.notice_change(p_id bigint, p_what text) returns int
language plpgsql security definer set search_path = public, app as $$
declare n public.notices; k int := 0;
begin
  select * into n from public.notices where id = p_id for update;
  if n.id is null or app.notice_reach() is null or not (n.created_by is not distinct from app.my_enroll() or app.my_role() = 'admin') then raise exception 'Only the sender or a System Admin can do this'; end if;
  if n.withdrawn_at is not null then raise exception 'This notice was withdrawn'; end if;
  if p_what = 'remind' then
    if exists (select 1 from public.notice_to where notice_id = p_id and reminded_at > now() - interval '1 hour') then raise exception 'A reminder was sent less than an hour ago'; end if;
    update public.notice_to set reminded_at = now() where notice_id = p_id and seen_at is null; get diagnostics k = row_count;
  elsif p_what = 'withdraw' then
    update public.notices set withdrawn_at = now() where id = p_id;
    update public.notice_to set reminded_at = null where notice_id = p_id; get diagnostics k = row_count;   -- the open pages hear of it
  else raise exception 'Unknown action'; end if;
  return k;
end $$;

do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app') and p.proname in ('notice_reach', 'notice_send', 'notice_list', 'notice_sent', 'notice_seen', 'notice_change') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f !~ '^app\.' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notice_to') then
    alter publication supabase_realtime add table public.notice_to;
  end if;
end $$;
commit;
notify pgrst, 'reload schema';

select 'Email Center notices are ready' as result;
