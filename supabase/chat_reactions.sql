-- ===========================================================================
-- Chat: emoji reactions on any message.
-- Run once in Supabase after showcause_chat.sql. Safe to run twice.
-- One reaction for each person on a message: {"enroll": "emoji"}. Only the emoji listed below are accepted,
-- so nothing else can be stored. 200 changes a day for each person keep the free plan safe.
-- ===========================================================================
begin;
alter table public.chat_messages add column if not exists reactions jsonb;
create table if not exists app.chat_react_log (enroll text primary key, day date not null, n int not null);
alter table app.chat_react_log enable row level security;
revoke all on app.chat_react_log from public, anon, authenticated;

-- the same emoji again, or null, takes the reaction away
create or replace function public.chat_react(p_id bigint, p_emoji text default null) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare m public.chat_messages; v_me text := app.my_enroll(); v_n int; v_day date := (now() at time zone 'Asia/Dhaka')::date;
begin
  select * into m from public.chat_messages where id = p_id for update;
  if m.id is null or not app.chat_in(m.room_id) then raise exception 'You are not in this chat'; end if;
  if m.kind <> 'text' or m.deleted_at is not null then raise exception 'You cannot react to this message'; end if;
  if p_emoji is not null and p_emoji <> all (array['👍', '❤️', '😂', '😮', '😢', '🙏', '🎉', '✅']) then raise exception 'This reaction is not available'; end if;
  insert into app.chat_react_log as l values (v_me, v_day, 1)
    on conflict (enroll) do update set n = case when l.day = v_day then l.n + 1 else 1 end, day = v_day returning n into v_n;
  if v_n > 200 then raise exception 'You have used all 200 reactions for today'; end if;
  update public.chat_messages
     set reactions = nullif(case when p_emoji is null or reactions ->> v_me = p_emoji then coalesce(reactions, '{}') - v_me
                                 else coalesce(reactions, '{}') || jsonb_build_object(v_me, p_emoji) end, '{}'::jsonb)
   where id = p_id returning * into m;
  return to_jsonb(m);
end $$;
revoke all on function public.chat_react(bigint, text) from public, anon;
grant execute on function public.chat_react(bigint, text) to authenticated;
commit;
notify pgrst, 'reload schema';

select 'Chat reactions are ready' as result;
