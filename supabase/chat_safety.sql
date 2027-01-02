-- ===========================================================================
-- Chat: mentions, limits for the free Supabase plan, and a safety filter.
-- Run once in Supabase after showcause_chat.sql. Safe to run twice.
--
-- MENTIONS   @name or @everyone in a group. Only members of the group can be mentioned.
-- LIMITS     change the numbers in app.chat_rules() below and run the file again.
--   Free plan: 500 MB database and 2 million live messages a month (one for each person who receives a message).
--   60 people x 100 messages x 26 days is at most 156,000 messages a month.
--   The chat stops at 150 MB, so it can never fill the database that holds the KPIs and reports.
-- SAFETY     code, commands, risky links, passwords for programs (tokens) and hidden characters are refused here,
--            in the database, so the page cannot be bypassed. Messages are also always shown as plain text.
-- ===========================================================================
begin;
alter table public.chat_messages add column if not exists mentions text[];
create index if not exists chat_messages_sender on public.chat_messages (enroll, created_at);

create or replace function app.chat_rules(out max_chars int, out per_day int, out per_minute int, out groups_per_day int, out max_mb int)
language sql immutable as $$ select 1000, 100, 10, 5, 150 $$;

-- what is wrong with a text: null, 'code', 'link', 'secret' or 'hidden'
create or replace function app.chat_unsafe(p_text text) returns text
language sql immutable set search_path = public, app as $$
  select case when p_text ~ E'[\u0001-\u0008\u000B\u000C\u000E-\u001F\u200B\u202A-\u202E\u2066-\u2069\uFEFF]' then 'hidden' else
    (select r.why from (values
      ('secret', $r$(gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|\msk-[a-z0-9_-]{20,}|sb_secret_[a-z0-9_-]{10,}|AIza[a-z0-9_-]{30,}|eyJ[a-z0-9_-]{10,}\.eyJ[a-z0-9_-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY)$r$),
      ('code', $r$<\s*/?\s*(script|iframe|img|svg|object|embed|link|meta|style|form|input|html|body|head|div|span|button|video|audio|base|math|template|textarea|a\s+href)\M$r$),
      ('code', $r$(<!--|<!doctype|<\?php|<\?=|<%|```|#!/)$r$),
      ('code', $r$\m(java|vb)script\s*:$r$),
      ('code', $r$\mdata:\s*[a-z]+/[a-z0-9.+-]+\s*[;,]$r$),
      ('code', $r$\mon(click|dblclick|error|load|mouse[a-z]+|key[a-z]+|focus|blur|submit|toggle|animation[a-z]+|pointer[a-z]+)\s*=\s*\S$r$),
      ('code', $r$&#x?[0-9a-f]{2,};?$r$),
      ('code', $r$\mfunction\s*\w*\s*\([^)]*\)\s*\{$r$),
      ('code', $r$(\)|\w)\s*=>\s*[\{\(]$r$),
      ('code', $r$\m(eval|atob|setTimeout|fetch|exec|system|require|import)(\s*\(\s*['"`]|\(\w)$r$),
      ('code', $r$\m(document\.(cookie|write|location|body)|window\.(location|open)|(local|session)Storage)\M$r$),
      ('code', $r$\m(const|var|let)\s+\w+\s*=\s*\S$r$),
      ('code', $r$\m(drop|truncate|alter)\s+(table|database|schema|function|policy|trigger|role)\M$r$),
      ('code', $r$\mcreate\s+(or\s+replace\s+\w+|(table|function|view|policy|role)\s+[\w."]+\s*\()$r$),
      ('code', $r$\mdelete\s+from\s+[\w."]+\s*(;|where\s+[\w."]+\s*(=|<|>|in\M|like\M))$r$),
      ('code', $r$\minsert\s+into\s+[\w."]+\s*(\(|values\M)$r$),
      ('code', $r$\mupdate\s+[\w."]+\s+set\s+[\w."]+\s*=$r$),
      ('code', $r$\munion\s+(all\s+)?select\M$r$),
      ('code', $r$\mselect\s+\*\s+from\M$r$),
      ('code', $r$\mselect\s+[\w.,\s"()]+\s+from\s+[\w."]+\s+where\s+[\w."]+\s*(=|<|>|in\s*\(|like\M)$r$),
      ('code', $r$'\s*(or|and)\s+'?\w+'?\s*=\s*'?\w$r$),
      ('code', $r$\m(rm\s+-[a-z]*[rf]|del\s+/[a-z]|format\s+[a-z]:|sudo\s+\w+|chmod\s+[+0-7]|cmd(\.exe)?\s+/[ck]|powershell(\.exe)?\s+-|invoke-(webrequest|expression)|(curl|wget)\s+(-|https?:)|reg\s+(add|delete)\s+hk|(mshta|certutil|bitsadmin|rundll32|regsvr32|schtasks)(\.exe)?\s+\S)$r$),
      ('link', $r$(https?://|www\.)\S+\.(exe|bat|cmd|scr|msi|vbs|vbe|jse|jar|ps1|hta|lnk|apk|reg|iso|dll|pif)($|[\s?#"')])$r$),
      ('link', $r$https?://[^/\s]*@$r$),
      ('link', $r$https?://(\d{1,3}\.){3}\d{1,3}$r$),
      ('link', $r$https?://[^/\s]*xn--$r$),
      ('link', $r$\m(file|ftp|smb)://$r$),
      ('link', $r$(^|[\s/.])(bit\.ly|tinyurl\.com|cutt\.ly|rb\.gy|is\.gd|t\.ly|shorturl\.at|ow\.ly|rebrand\.ly|grabify\.link|iplogger\.(org|com))/\S$r$)
    ) as r(why, re) where normalize(p_text, NFKC) ~* r.re limit 1) end
$$;

create or replace function app.chat_guard() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare r record; v_bad text; n int; v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';
begin
  select * into r from app.chat_rules();
  if tg_table_name = 'chat_rooms' then
    if new.title is not null and (tg_op = 'INSERT' or new.title is distinct from old.title) and app.chat_unsafe(new.title) is not null then
      raise exception 'This group name is not allowed. Use plain words.'; end if;
    if tg_op = 'INSERT' and new.kind = 'group' and (select count(*) from public.chat_rooms where kind = 'group' and created_by = new.created_by and created_at >= v_day) >= r.groups_per_day then
      raise exception 'You can create % groups a day', r.groups_per_day; end if;
    return new;
  end if;
  if new.kind <> 'text' or (tg_op = 'UPDATE' and new.body = old.body) or new.deleted_at is not null then return new; end if;
  if char_length(new.body) > r.max_chars then raise exception 'A message can have % characters at most. Yours has %.', r.max_chars, char_length(new.body); end if;
  v_bad := app.chat_unsafe(new.body);
  if v_bad is not null then
    raise exception '%', case v_bad
      when 'code' then 'Not sent: code and commands are not allowed in the chat. Write it in plain words.'
      when 'link' then 'Not sent: this link is not allowed. Links to programs, short links and hidden addresses are blocked. Paste the full Google Drive or website link.'
      when 'secret' then 'Not sent: this looks like a secret key or token. Never share it in a chat.'
      else 'Not sent: the text has hidden characters. Type it again instead of pasting it.' end;
  end if;
  if tg_op = 'UPDATE' then
    if old.edited_at > now() - interval '5 seconds' then raise exception 'Wait a few seconds before you edit again'; end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('chat:' || new.enroll));   -- two messages at the same moment are counted one after the other
  select count(*) into n from public.chat_messages where enroll = new.enroll and kind = 'text' and created_at > now() - interval '1 minute';
  if n >= r.per_minute then raise exception 'Too fast: % messages a minute at most. Wait a moment.', r.per_minute; end if;
  select count(*) into n from public.chat_messages where enroll = new.enroll and kind = 'text' and created_at >= v_day;
  if n >= r.per_day then raise exception 'You have sent % messages today, the daily limit. You can write again tomorrow.', r.per_day; end if;
  if pg_total_relation_size('public.chat_messages') > r.max_mb * 1048576::bigint then raise exception 'The chat storage is full. Please tell the System Admin.'; end if;
  return new;
end $$;
drop trigger if exists chat_messages_guard on public.chat_messages;
create trigger chat_messages_guard before insert or update of body on public.chat_messages for each row execute function app.chat_guard();
drop trigger if exists chat_rooms_guard on public.chat_rooms;
create trigger chat_rooms_guard before insert or update of title on public.chat_rooms for each row execute function app.chat_guard();

-- what the page shows under the message box; the storage only for a System Admin
create or replace function public.chat_limits() returns jsonb
language sql stable security definer set search_path = public, app as $$
  select case when not app.is_person() then null else jsonb_build_object('chars', r.max_chars, 'day', r.per_day,
    'used', (select count(*) from public.chat_messages where enroll = app.my_enroll() and kind = 'text' and created_at >= date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'))
    || case when app.my_role() = 'admin' then jsonb_build_object('mb', round(pg_total_relation_size('public.chat_messages') / 1048576.0, 1), 'max_mb', r.max_mb) else '{}' end end
  from app.chat_rules() r
$$;

-- >>> shared with showcause_chat.sql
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
-- <<< shared

do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where (n.nspname = 'public' and p.proname in ('chat_send', 'chat_change', 'chat_list', 'chat_limits')) or (n.nspname = 'app' and p.proname in ('chat_rules', 'chat_unsafe', 'chat_guard', 'chat_mentions')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f !~ '^app\.' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
commit;
notify pgrst, 'reload schema';

select 'Chat is ready: mentions, ' || max_chars || ' characters a message, ' || per_day || ' messages a day, safety filter on' as result from app.chat_rules();
