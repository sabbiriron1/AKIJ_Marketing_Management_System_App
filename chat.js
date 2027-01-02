/* =========================================================================
   Chat — loaded after showcause.js, before maya.js.
   One-to-one chats and groups between everyone on the team list. Messages
   arrive live. Only members can read a chat; the database checks every call
   (supabase/showcause_chat.sql). Mentions, limits and the safety filter are
   in supabase/chat_safety.sql: the database refuses, the page only explains.
   Reactions are in supabase/chat_reactions.sql.
   ========================================================================= */
(function () {
  'use strict';
  const C = window.CHAT = { rooms: null, msgs: {}, more: {}, room: null, draft: {}, reply: null, edit: null, live: false, missing: false, q: '', at: 0, lim: { chars: 1000 }, limAt: 0 };
  ICON_PATHS.chat = '<path d="M7.800 5.400A3 3 0 0 1 10.500 3.600H19a3 3 0 0 1 3 3v3.800a3 3 0 0 1-2.400 2.900v2.500l-.9-.7"/><path fill="currentColor" stroke="none" fill-rule="evenodd" d="M5.200 7.900h8.600a3.400 3.400 0 0 1 3.400 3.400v3.400a3.400 3.400 0 0 1-3.400 3.400H9.400l-3.900 3.200a.6.6 0 0 1-1-.5v-2.800a3.400 3.400 0 0 1-2.700-3.300v-3.400a3.400 3.400 0 0 1 3.400-3.400zM4.800 13a1.150 1.150 0 1 0 2.300 0a1.150 1.150 0 1 0-2.300 0zM8.350 13a1.150 1.150 0 1 0 2.300 0a1.150 1.150 0 1 0-2.300 0zM11.900 13a1.150 1.150 0 1 0 2.300 0a1.150 1.150 0 1 0-2.300 0z"/>';
  const EMO = '👍 🙏 😊 😂 ❤️ 🎉 👏 🔥 ✅ 👀 🤝 💯 😮 😢 🙌 💪 📌 📎 ⏰ ☕ 🚀 ⭐ ❓ ❗'.split(' ');
  const REACT = [['👍', 'Like'], ['❤️', 'Love'], ['😂', 'Funny'], ['😮', 'Surprised'], ['😢', 'Sad'], ['🙏', 'Thanks'], ['🎉', 'Celebrate'], ['✅', 'Done']];
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !isGuest() && !!cloud.sb;
  const me = () => cloud.me.enroll;
  const emp = en => rosterBy('enroll', en);
  const nm = en => (emp(en) || {}).name || nameOfEnroll(en) || en;
  const rm = id => (C.rooms || []).find(r => r.id === id);
  const other = r => (r.members.find(m => m.e !== me()) || r.members[0]).e;
  const title = r => r.kind === 'group' ? r.title : nm(other(r));
  const av = r => r.kind === 'group' ? `<span class="org-av cht-g" aria-hidden="true">${icon('users', 17)}</span>` : avatarHtml(other(r), nm(other(r)));
  const count = () => on() && C.rooms ? C.rooms.reduce((n, r) => n + (r.unread || 0), 0) : 0;
  const mentions = () => on() && C.rooms ? C.rooms.reduce((n, r) => n + (r.mention || 0), 0) : 0;
  const forMe = m => !!m.mentions && m.enroll !== me() && (m.mentions.indexOf(me()) !== -1 || m.mentions.indexOf('*') !== -1);
  const day = t => new Date(t).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', year: 'numeric' });
  const clock = t => new Date(t).toLocaleTimeString('en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit' });
  const today = () => day(Date.now());
  const say = (r, l) => !l ? 'No messages yet' : l.deleted ? 'Message deleted' : l.kind === 'note' ? l.body : (l.enroll === me() ? 'You: ' : r.kind === 'group' ? nm(l.enroll).split(' ').slice(0, 2).join(' ') + ': ' : '') + l.body;
  const rpc = (n, a) => cloud.sb.rpc(n, a).then(x => x, e => ({ error: e }));
  const bad = r => { if (!r.error) return false; toast(r.error.message || 'It did not work. Try again.', 'danger'); return true; };
  const looking = id => ui.view === 'chat' && C.room === id && !document.hidden && document.hasFocus();

  /* ---------- load ---------- */
  async function load(notify) {
    if (!on()) return;
    const who = me(), old = C.rooms, r = await rpc('chat_list');
    if (who !== me()) return;
    if (r.error) { C.missing = /chat_list|schema cache|could not find|does not exist/i.test(r.error.message || ''); return; }
    C.missing = false; C.at = Date.now(); C.rooms = r.data || [];
    if (old && notify) C.rooms.forEach(x => { const b = old.find(y => y.id === x.id); if (x.unread && x.last && x.last.enroll !== me() && (!b || (b.last || {}).id !== x.last.id)) ping(x, x.last); });
    if (!C.ch) live();
    paint(); badgeUp();
    const cur = rm(C.room), l = C.msgs[C.room];
    if (cur && ui.view === 'chat' && l && cur.last && !l.some(m => m.id >= cur.last.id)) await history(C.room);
    else if (cur && cur.unread && looking(C.room)) read(C.room);
  }
  /* with the bell's 20-second check: every time without a live connection, otherwise every two minutes */
  const tick = notify => (!on() || (C.live && Date.now() - C.at < 120000)) ? null : load(notify);
  async function history(id, before) {
    const r = await rpc('chat_history', { p_room: id, p_before: before || null });
    if (bad(r)) return;
    const got = (r.data || []).slice().sort((a, b) => a.id - b.id); let have = C.msgs[id] || [];
    /* more than 50 arrived meanwhile: start from the newest, so none in between is skipped unseen */
    if (!before && got.length === 50 && have.length && have[have.length - 1].id < got[0].id) have = [];
    const ids = {}; got.forEach(m => { ids[m.id] = 1; });
    C.msgs[id] = got.concat(have.filter(m => !ids[m.id])).sort((a, b) => a.id - b.id);
    if (before || !have.length) C.more[id] = got.length === 50;
    if (C.room === id) thread(before ? 'keep' : 'end');
    if (looking(id)) read(id);
  }
  function live() {
    if (typeof cloud.sb.channel !== 'function') return;
    let t; const again = () => { clearTimeout(t); t = setTimeout(() => load(true), 500); };
    try {
      C.ch = cloud.sb.channel('chat-' + me())
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, p => { if (!rm(p.new.room_id) || p.new.kind === 'note') again(); incoming(p.new); })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages' }, p => changed(p.new))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_members', filter: 'enroll=eq.' + me() }, again)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_members' }, p => {
          const r = rm(p.new.room_id), m = r && r.members.find(x => x.e === p.new.enroll); if (!m) return;
          m.r = p.new.read_id; if (m.e === me() && r.read_id < m.r) { r.read_id = m.r; if (r.last && r.last.id <= m.r) r.unread = r.mention = 0; paint(); badgeUp(); }
          if (C.room === r.id) seenLine();
        });
      C.ch.subscribe(s => { const was = C.live; C.live = s === 'SUBSCRIBED'; if (C.live && !was && C.at) again(); });
    } catch (e) { C.live = false; }
  }
  /* today's count and the longest text allowed; the database has the last word */
  async function limits() {
    if (Date.now() - C.limAt < 300000) return lim();
    C.limAt = Date.now(); const r = await rpc('chat_limits'); if (!r.error && r.data) C.lim = r.data; lim();
  }
  function incoming(m) {
    const r = rm(m.room_id); if (!r) return;
    const l = C.msgs[r.id];
    if (l && !l.some(x => x.id === m.id)) { l.push(m); l.sort((a, b) => a.id - b.id); }
    if (!r.last || m.id > r.last.id) {
      r.last = { id: m.id, enroll: m.enroll, kind: m.kind, body: m.body, at: m.created_at, deleted: false, mentions: m.mentions }; r.last_at = m.created_at;
      if (m.enroll !== me() && m.kind === 'text') { r.unread = (r.unread || 0) + 1; if (forMe(m)) r.mention = (r.mention || 0) + 1; ping(r, m); }
      C.rooms.sort((a, b) => new Date(b.last_at) - new Date(a.last_at));
    }
    if (C.room === r.id) { thread(m.enroll === me() ? 'end' : 'near'); if (looking(r.id)) read(r.id); }
    paint(); badgeUp();
  }
  function changed(m) {
    const l = C.msgs[m.room_id], i = l ? l.findIndex(x => x.id === m.id) : -1, r = rm(m.room_id);
    if (i !== -1) { l[i] = m = Object.assign({}, l[i], m); /* a live update can leave out a long text that did not change */
      if (C.room === m.room_id) thread('keep'); }
    if (r && r.last && r.last.id === m.id && m.body != null) { r.last.body = m.body; r.last.deleted = !!m.deleted_at; paint(); }
  }
  function ping(r, m) {
    if (looking(r.id) || C.pinged === m.id) return;
    C.pinged = m.id;
    const at = forMe(m), t = at ? '@ ' + nm(m.enroll) + ' mentioned you in ' + title(r) + ': ' + String(m.body).slice(0, 120) : '💬 ' + (r.kind === 'group' ? title(r) + ' · ' : '') + nm(m.enroll) + ': ' + String(m.body).slice(0, 120);
    if (at || ui.view !== 'chat') toast(t, at ? 'warning' : 'info');
    if (typeof desktopNotify === 'function') desktopNotify([t], 'chat');
  }
  function read(id) {
    const r = rm(id); if (!r || !r.unread) return;
    r.unread = 0; r.mention = 0; paint(); badgeUp(); rpc('chat_read', { p_room: id });
  }

  /* ---------- the button at the top ---------- */
  function badgeUp() {
    const b = $('#chatBtn'); if (!b) return;
    const n = count(), at = mentions(); topIcon('#chatBtn', on() && !C.missing ? 'chat' : '', n, n ? n + ' unread message' + (n > 1 ? 's' : '') + (at ? ', ' + at + ' mention' + (at > 1 ? '' : 's') + ' you' : '') : 'Chat', at);
  }

  /* ---------- the page ---------- */
  function render() {
    const want = +ui.tabs.chat || null;
    if (!on()) return pageHead('Team', 'Chat', '', '') + emptyState('shield', 'Sign in to chat', 'Chat is for people on the team list.');
    if (C.missing) return pageHead('Team', 'Chat', '', '') + `<div class="callout mt-16">${icon('alert', 18)}<div>Not switched on yet: the System Admin runs supabase/showcause_chat.sql in Supabase first.</div></div>`;
    if (want !== C.room) { C.room = want; C.rx = null; C.reply = null; C.edit = null; }
    if (!C.rooms) load();
    setTimeout(() => { fit(); paint(); openRoom(); }, 0);
    return `<div class="cht${C.room ? ' open' : ''}" id="cht"><aside class="cht-l"><div class="cht-lh"><h1>Chat</h1><button type="button" class="btn sm primary" data-action="cht-new">${icon('plus', 14)}<span>New chat</span></button></div>
      <input class="input" id="chtFind" placeholder="Search chats or people" autocomplete="off" aria-label="Search chats or people" value="${esc(C.q)}"><div class="cht-rooms" id="chtRooms"></div></aside><section class="cht-r" id="chtMain"></section></div>`;
  }
  /* the chat fills the window, whatever stands above it */
  function fit() { const b = $('#cht'); if (b) b.style.height = Math.max(380, window.innerHeight - (b.getBoundingClientRect().top + window.scrollY) - 20) + 'px'; }
  window.addEventListener('resize', fit);
  function paint() {
    const box = $('#chtRooms'); if (!box) return;
    if (!C.rooms) { box.innerHTML = '<p class="muted cht-e">Loading…</p>'; return; }
    const q = C.q.trim().toLowerCase(), l = C.rooms.filter(r => !q || title(r).toLowerCase().indexOf(q) !== -1);
    const has = {}; C.rooms.forEach(r => { if (r.kind === 'direct') has[other(r)] = 1; });
    const ppl = q ? people().filter(e => !has[e.enroll] && (e.name + ' ' + e.enroll).toLowerCase().indexOf(q) !== -1).slice(0, 12) : [];
    box.innerHTML = l.map(r => `<button type="button" class="cht-i${r.id === C.room ? ' on' : ''}${r.unread ? ' un' : ''}" data-action="cht-go" data-id="${r.id}">${av(r)}<span class="cht-it"><b>${esc(title(r))}</b><span>${esc(say(r, r.last))}</span></span><span class="cht-ix"><small>${r.last ? (day(r.last.at) === today() ? clock(r.last.at) : esc(day(r.last.at).replace(/ \d{4}$/, ''))) : ''}</small>${r.mention ? '<i class="at" title="You are mentioned">@</i>' : ''}${r.unread ? `<i>${r.unread > 99 ? '99+' : r.unread}</i>` : ''}</span></button>`).join('')
      + (ppl.length ? '<div class="cht-s">People</div>' + ppl.map(e => `<button type="button" class="cht-i" data-action="cht-with" data-id="${esc(e.enroll)}">${avatarHtml(e.enroll, e.name)}<span class="cht-it"><b>${esc(e.name)}</b><span>${esc(e.designation || '')}</span></span></button>`).join('') : '')
      || `<p class="muted cht-e">${q ? 'Nobody matches.' : 'No chats yet. Press “New chat” or search a name.'}</p>`;
  }
  const people = () => cloud.roster.filter(e => e.active !== false && !/^guest:/.test(e.enroll) && e.enroll !== me()).sort((a, b) => a.name.localeCompare(b.name));
  function openRoom() {
    const box = $('#chtMain'); if (!box) return;
    const r = rm(C.room);
    if (!r) { box.innerHTML = C.room && !C.rooms ? '<p class="muted cht-e">Loading…</p>' : emptyState('chat', 'Choose a chat', 'Pick a chat on the left, or press “New chat” to write to anyone or make a group.'); box.dataset.room = ''; if (C.room && !C.rooms) load().then(() => { if (C.rooms && ui.view === 'chat') openRoom(); }); return; }
    box.dataset.room = r.id;
    const o = r.kind === 'direct' ? emp(other(r)) : null, gone = r.kind === 'direct' && (!o || o.active === false);
    box.innerHTML = `<header class="cht-h"><button type="button" class="icon-btn cht-back" data-action="cht-back" aria-label="Back to chats"><svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>${av(r)}
      <div class="cht-ht"><b>${o ? personLink(o.enroll, null, true) : esc(title(r))}</b><small>${r.kind === 'group' ? r.members.length + ' members' : esc((o || {}).designation || '')}</small></div>${r.kind === 'group' ? '<button type="button" class="btn sm" data-action="cht-info">Members</button>' : ''}</header>
      <div class="cht-m" id="chtMsgs" tabindex="0" aria-live="polite" aria-label="Messages"></div>
      <div class="cht-f">${gone ? '<p class="muted">This person is no longer active.</p>' : `<div id="chtCtx"></div><div class="cht-emo" id="chtEmo" hidden>${EMO.map(x => `<button type="button" data-action="cht-emo" data-e="${x}" aria-label="${x}">${x}</button>`).join('')}</div>
      <div class="cht-w"><button type="button" class="icon-btn" data-action="cht-emos" aria-label="Emoji">😊</button><textarea id="chtText" rows="1" placeholder="Write a message" aria-label="Write a message" aria-describedby="chtLim"></textarea><button type="button" class="btn primary" data-action="cht-send">${icon('send', 15)}<span>Send</span></button></div><div class="cht-lim" id="chtLim"></div><div class="cht-at" id="chtAt" role="listbox" aria-label="Mention someone" hidden></div>`}</div>`;
    const t = $('#chtText'); if (t) { t.value = C.draft[r.id] || ''; grow(t); if (window.innerWidth > 760) t.focus(); }
    ctx(); lim(); limits(); thread('end'); history(r.id);
  }
  function thread(where) {
    const box = $('#chtMsgs'), r = rm(C.room); if (!box || !r) return;
    const l = C.msgs[r.id]; if (!l) { box.innerHTML = '<p class="muted cht-e">Loading…</p>'; return; }
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 140, fromEnd = box.scrollHeight - box.scrollTop;
    let d = '', prev = null;
    box.innerHTML = (C.more[r.id] ? '<button type="button" class="btn sm cht-old" data-action="cht-old">Show older messages</button>' : '') + (l.length ? '' : '<p class="muted cht-e">No messages yet. Say hello.</p>') + l.map(m => {
      let h = ''; const dd = day(m.created_at); if (dd !== d) { h += `<div class="cht-d"><span>${dd === today() ? 'Today' : esc(dd)}</span></div>`; d = dd; prev = null; }
      if (m.kind === 'note') { prev = null; return h + `<div class="cht-n">${esc(m.body)}</div>`; }
      const mine = m.enroll === me(), same = prev && prev.enroll === m.enroll && new Date(m.created_at) - new Date(prev.created_at) < 3e5, q = m.reply_to && l.find(x => x.id === m.reply_to); prev = m;
      return h + `<div class="cht-b${mine ? ' me' : ''}${forMe(m) && !m.deleted_at ? ' hit' : ''}${same ? ' same' : ''}" data-m="${m.id}">${mine ? '' : same ? '<span class="cht-gap"></span>' : avatarHtml(m.enroll, nm(m.enroll), 'sm')}<div class="cht-bb">${!mine && !same && r.kind === 'group' ? `<small class="cht-who">${esc(nm(m.enroll))}</small>` : ''}
        <div class="cht-t${m.deleted_at ? ' del' : ''}">${m.reply_to ? `<div class="cht-q">${q ? `<b>${esc(q.enroll === me() ? 'You' : nm(q.enroll))}</b> ${esc(q.deleted_at ? 'Message deleted' : q.body.slice(0, 120))}` : 'An earlier message'}</div>` : ''}${m.deleted_at ? 'Message deleted' : marked(m)}</div>${reacts(m, mine)}
        <small class="cht-tm">${clock(m.created_at)}${m.edited_at && !m.deleted_at ? ' · edited' : ''}${m.deleted_at ? '' : `<span class="cht-a"><button type="button" data-action="cht-rx" data-id="${m.id}" aria-expanded="${C.rx === m.id}">React</button><button type="button" data-action="cht-reply" data-id="${m.id}">Reply</button>${mine ? `<button type="button" data-action="cht-edit" data-id="${m.id}">Edit</button><button type="button" data-action="cht-del" data-id="${m.id}">Delete</button>` : ''}</span>`}</small></div></div>`;
    }).join('') + '<div class="cht-seen" id="chtSeen"></div>';
    seenLine();
    if (where === 'keep') box.scrollTop = box.scrollHeight - fromEnd; else if (where === 'end' || near) box.scrollTop = box.scrollHeight; else box.scrollTop = box.scrollHeight - fromEnd;
  }
  function seenLine() {
    const el = $('#chtSeen'), r = rm(C.room), l = (C.msgs[C.room] || []).filter(m => m.kind === 'text'), m = l[l.length - 1]; if (!el || !r) return;
    if (!m || m.enroll !== me()) { el.textContent = ''; return; }
    const by = r.members.filter(x => x.e !== me() && x.r >= m.id);
    el.textContent = !by.length ? '' : r.kind === 'direct' ? 'Seen' : by.length === r.members.length - 1 ? 'Seen by everyone' : 'Seen by ' + by.slice(0, 3).map(x => nm(x.e)).join(', ') + (by.length > 3 ? ' and ' + (by.length - 3) + ' more' : '');
  }
  /* ---------- reactions: one for each person on a message ---------- */
  function reacts(m) {
    if (m.deleted_at) return '';
    const by = m.reactions || {}, who = {}; Object.keys(by).forEach(e => { (who[by[e]] = who[by[e]] || []).push(e); });
    const names = l => l.map(e => e === me() ? 'You' : nm(e)).sort((a, b) => (b === 'You') - (a === 'You') || a.localeCompare(b)).join(', ');
    const b = (x, cls, t, body) => `<button type="button" class="${cls}${by[me()] === x ? ' on' : ''}" data-action="cht-react" data-id="${m.id}" data-e="${x}" aria-pressed="${by[me()] === x}" title="${esc(t)}" aria-label="${esc(t)}">${body}</button>`;
    const used = REACT.filter(x => who[x[0]]);
    return (used.length ? `<div class="cht-rc">${used.map(x => b(x[0], 'cht-rb', x[1] + ': ' + names(who[x[0]]), x[0] + ' <span>' + who[x[0]].length + '</span>')).join('')}</div>` : '')
      + (C.rx === m.id ? `<div class="cht-rx" id="chtRx"><div>${REACT.map(x => b(x[0], 'cht-re', x[1], x[0])).join('')}</div>${used.map(x => `<small><span>${x[0]}</span> ${who[x[0]].map(e => e === me() ? 'You' : personLink(e, null, true)).join(', ')}</small>`).join('')}</div>` : '');
  }
  function rxOpen(id) { C.rx = C.rx === id ? null : id; thread('keep'); const el = $('#chtRx'); if (el) el.scrollIntoView({ block: 'nearest' }); }
  async function react(id, x) {
    if (C.reacting) return; C.reacting = true; const r = await rpc('chat_react', { p_id: id, p_emoji: x }); C.reacting = false;
    if (r.error && /could not find|schema cache/i.test(r.error.message || '')) { toast('Reactions are not switched on yet: the System Admin runs supabase/chat_reactions.sql in Supabase first.', 'warning'); return; }
    if (bad(r)) return; C.rx = null; changed(r.data);
  }
  const msg = id => (C.msgs[C.room] || []).find(m => String(m.id) === String(id));
  function ctx() {
    const el = $('#chtCtx'); if (!el) return; const m = C.edit || C.reply;
    el.innerHTML = m ? `<div class="cht-c"><span><b>${C.edit ? 'Editing your message' : 'Reply to ' + esc(m.enroll === me() ? 'yourself' : nm(m.enroll))}</b> ${C.edit ? '' : esc(m.body.slice(0, 100))}</span><button type="button" class="icon-btn" data-action="cht-cx" aria-label="Cancel">${icon('close', 15)}</button></div>` : '';
  }
  /* ---------- mentions: @name or @everyone, in groups ---------- */
  const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const atRx = s => new RegExp('(^|[^\\p{L}\\p{N}_])@(' + s + ')(?![\\p{L}\\p{N}_])', 'giu');
  /* who a text mentions: the longest names first, so "@Rahim Uddin" is not also "@Rahim" */
  function named(r, v) {
    if (r.kind !== 'group') return [];
    if (atRx('everyone').test(v)) return ['*'];
    const got = []; r.members.filter(m => m.e !== me()).map(m => [m.e, nm(m.e)]).sort((a, b) => b[1].length - a[1].length).forEach((x, i, all) => {
      if (got.indexOf(x[0]) !== -1 || !atRx(rx(x[1])).test(v)) return;
      all.filter(y => y[1] === x[1]).forEach(y => got.push(y[0])); v = v.replace(atRx(rx(x[1])), '$1 ');
    });
    return got;
  }
  function marked(m) {
    const h = linkify(m.body); if (!m.mentions || !m.mentions.length) return h;
    const names = m.mentions.map(e => e === '*' ? 'everyone' : nm(e)).sort((a, b) => b.length - a.length).map(n => rx(esc(n))).join('|'), re = atRx(names), mine = m.mentions.indexOf(me()) !== -1 ? nm(me()) : '';
    return h.split(/(<[^>]*>)/).map(x => x[0] === '<' ? x : x.replace(re, (_, b, n) => { const all = /^everyone$/i.test(n), en = all ? '' : m.mentions.find(e => esc(nm(e)).toLowerCase() === n.toLowerCase()); return `${b}<span class="cht-tag${all || n.toLowerCase() === esc(mine).toLowerCase() ? ' you' : ''}">${en ? personLink(en, '@' + nm(en), true) : '@' + n}</span>`; })).join('');
  }
  const atNow = t => { const s = t.value.slice(0, t.selectionStart), m = s.match(/(^|\s)@([^\s@]*(?: [^\s@]+){0,2})$/); return m ? { q: m[2].toLowerCase(), from: s.length - m[2].length - 1 } : null; };
  function atList() {
    const box = $('#chtAt'), t = $('#chtText'), r = rm(C.room); if (!box || !t) return;
    const a = r && r.kind === 'group' ? atNow(t) : null;
    const l = !a ? [] : [{ n: 'everyone', s: 'All ' + r.members.length + ' members' }].concat(r.members.filter(m => m.e !== me() && (emp(m.e) || {}).active !== false).map(m => ({ e: m.e, n: nm(m.e), s: (emp(m.e) || {}).designation || '' })).sort((x, y) => x.n.localeCompare(y.n)))
      .filter(x => x.n.toLowerCase().split(' ').some((w, i, ws) => ws.slice(i).join(' ').indexOf(a.q) === 0)).slice(0, 7);
    C.atL = l; C.atI = Math.min(C.atI || 0, Math.max(0, l.length - 1)); box.hidden = !l.length;
    box.innerHTML = l.map((x, i) => `<button type="button" role="option" aria-selected="${i === C.atI}" class="${i === C.atI ? 'on' : ''}" data-action="cht-at" data-i="${i}" tabindex="-1">${x.e ? avatarHtml(x.e, x.n, 'sm') : `<span class="org-av sm cht-g" aria-hidden="true">${icon('users', 13)}</span>`}<b>${esc(x.n)}</b><small>${esc(x.s)}</small></button>`).join('');
  }
  function atPick(i) {
    const t = $('#chtText'), a = atNow(t), x = (C.atL || [])[i]; if (!a || !x) return;
    const end = t.selectionStart, put = '@' + x.n + ' '; t.value = t.value.slice(0, a.from) + put + t.value.slice(end).replace(/^ /, '');
    t.selectionStart = t.selectionEnd = a.from + put.length; if (!C.edit) C.draft[C.room] = t.value; C.atI = 0; grow(t); lim(); atList(); t.focus();
  }
  function lim() {
    const el = $('#chtLim'), t = $('#chtText'), r = rm(C.room), L = C.lim; if (!el || !t || !r) return;
    const n = [...t.value.trim()].length, over = n > L.chars, full = L.day && L.used >= L.day && !C.edit, b = t.parentNode.querySelector('[data-action="cht-send"]');
    el.innerHTML = `<span>${r.kind === 'group' ? 'Type @ to mention someone' : ''}</span><span>${L.day ? `<span class="${full ? 'bad' : ''}">${L.used} of ${L.day} messages today</span> · ` : ''}${L.max_mb ? `storage ${L.mb} of ${L.max_mb} MB · ` : ''}<span class="${over ? 'bad' : ''}">${n} / ${L.chars}<span class="cht-cw"> characters</span></span></span>`;
    if (b) b.disabled = !!(over || full);
  }
  const grow = t => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 150) + 'px'; };
  async function send() {
    const t = $('#chtText'), id = C.room; if (!t || C.sending) return;
    const v = t.value.trim(); if (!v) return;
    if ([...v].length > C.lim.chars) { toast('A message can have ' + C.lim.chars + ' characters at most. Make it shorter or send it in parts.', 'warning'); return; }
    const ed = C.edit, at = named(rm(id), v), fn = ed ? 'chat_change' : 'chat_send', args = ed ? { p_id: ed.id, p_body: v } : { p_room: id, p_body: v, p_reply: C.reply ? C.reply.id : null };
    C.sending = true; let r = await rpc(fn, at.length ? Object.assign({ p_mentions: at }, args) : args);
    if (at.length && r.error && /could not find|schema cache/i.test(r.error.message || '')) r = await rpc(fn, args);   /* chat_safety.sql is not run yet: sent without the mention */
    C.sending = false;
    if (bad(r)) return;   /* the text stays in the box */
    C.draft[id] = ''; C.edit = C.reply = null;
    if (ed) changed(r.data); else { incoming(r.data); if (C.lim.day) C.lim.used++; }
    const n = $('#chtText'); if (n && C.room === id) { if (n.value.trim() === v) n.value = ''; grow(n); n.focus(); } ctx(); lim(); atList();
  }

  /* ---------- new chat, group, members ---------- */
  function picker(ttl, sub, opt) {
    const skip = opt.skip || {}; C.pick = {}; C.pk = opt;
    $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(ttl)}"><div class="modal-head"><div><h2>${esc(ttl)}</h2><p>${esc(sub)}</p></div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <div class="modal-body"><input id="chtPf" class="input" placeholder="Search a name or enroll ID" autocomplete="off" aria-label="Search people"><div class="shc-pick cht-pick" id="chtPick">${people().filter(e => !skip[e.enroll]).map(e => `<label data-s="${esc((e.name + ' ' + e.enroll + ' ' + (e.designation || '') + ' ' + (FN_KEYS[e.function_key] || '')).toLowerCase())}"><input type="checkbox" value="${esc(e.enroll)}">${avatarHtml(e.enroll, e.name, 'sm')}<span>${esc(e.name)}<small>${esc(e.designation || '')}</small></span></label>`).join('')}</div>
      ${opt.add ? '' : '<div class="field mt-12" id="chtGn" hidden><label for="chtGt">Group name</label><input id="chtGt" class="input" maxlength="80" placeholder="Eid campaign team"></div>'}</div>
      <div class="modal-foot"><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="button" class="btn primary" id="chtOk" data-action="cht-ok" disabled>${opt.add ? 'Add' : 'Start chat'}</button></div></div></div>`;
    document.body.classList.add('modal-open'); $('#chtPf').focus();
  }
  const picked = () => Object.keys(C.pick || {}).filter(k => C.pick[k]);
  function tally() { const n = picked().length, b = $('#chtOk'), g = $('#chtGn'); if (g) g.hidden = n < 2; if (b) { b.disabled = !n; b.textContent = C.pk.add ? (n ? 'Add ' + n : 'Add') : n > 1 ? 'Create group of ' + (n + 1) : 'Start chat'; } }
  function info() {
    const r = rm(C.room); if (!r || r.kind !== 'group') return;
    const mm = r.members.slice().sort((a, b) => (b.o - a.o) || nm(a.e).localeCompare(nm(b.e)));
    $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal" role="dialog" aria-modal="true" aria-label="Group members"><div class="modal-head"><div><h2>${esc(r.title)}</h2><p>${r.members.length} members</p></div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div><div class="modal-body">
      ${r.owner ? `<div class="field"><label for="chtRn">Group name</label><div class="cht-rn"><input id="chtRn" class="input" maxlength="80" value="${esc(r.title)}"><button type="button" class="btn" data-action="cht-rename">Save</button></div></div>` : ''}
      <div class="cht-mm mt-12">${mm.map(m => `<div>${personLink(m.e)}<span>${m.o ? badge('Runs the group', 'info') : ''}${r.owner && m.e !== me() ? `<button type="button" class="btn sm danger-hover" data-action="cht-rem" data-id="${esc(m.e)}">Remove</button>` : ''}</span></div>`).join('')}</div></div>
      <div class="modal-foot"><button type="button" class="btn danger-hover" data-action="cht-leave">Leave group</button><span style="flex:1"></span><button type="button" class="btn" data-action="close-modal">Close</button>${r.owner ? '<button type="button" class="btn primary" data-action="cht-add">Add people</button>' : ''}</div></div></div>`;
    document.body.classList.add('modal-open');
  }
  async function groupEdit(a, done) { const id = C.room, r = await rpc('chat_group_edit', Object.assign({ p_room: id }, a)); if (bad(r)) return false; if (done) toast(done, 'success'); await load(); if (ui.view === 'chat' && rm(id)) openRoom(); return true; }
  function show(id) { closeModal(); if (ui.view === 'chat' && +ui.tabs.chat === id) { C.room = null; renderView(); } else goto('chat/' + id); }
  async function withPerson(en) { const r = await rpc('chat_direct', { p_enroll: en }); if (bad(r)) return; C.q = ''; await load(); show(+r.data); }

  document.addEventListener('click', async e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="cht-"]') : null; if (!el) return;
    const a = el.dataset.action, id = el.dataset.id;
    if (a === 'cht-page') goto('chat');
    else if (a === 'cht-go') show(+id);
    else if (a === 'cht-back') goto('chat');
    else if (a === 'cht-with') withPerson(id);
    else if (a === 'cht-new') picker('New chat', 'Choose one person, or two or more to make a group', {});
    else if (a === 'cht-info') info();
    else if (a === 'cht-send') send();
    else if (a === 'cht-at') atPick(+el.dataset.i);
    else if (a === 'cht-rx') rxOpen(+id);
    else if (a === 'cht-react') react(+id, el.dataset.e);
    else if (a === 'cht-old') { el.disabled = true; history(C.room, C.msgs[C.room][0].id); }
    else if (a === 'cht-emos') { const b = $('#chtEmo'); b.hidden = !b.hidden; }
    else if (a === 'cht-emo') { const t = $('#chtText'), s = t.selectionStart; t.value = t.value.slice(0, s) + el.dataset.e + t.value.slice(t.selectionEnd); t.selectionStart = t.selectionEnd = s + el.dataset.e.length; if (!C.edit) C.draft[C.room] = t.value; lim(); t.focus(); }
    else if (a === 'cht-reply') { C.reply = msg(id); C.edit = null; ctx(); $('#chtText').focus(); }
    else if (a === 'cht-edit') { C.edit = msg(id); C.reply = null; const t = $('#chtText'); t.value = C.edit.body; grow(t); ctx(); lim(); t.focus(); }
    else if (a === 'cht-cx') { const t = $('#chtText'); if (C.edit) { t.value = ''; C.draft[C.room] = ''; grow(t); } C.edit = C.reply = null; ctx(); lim(); t.focus(); }
    else if (a === 'cht-del') { if (el.dataset.sure) { const r = await rpc('chat_change', { p_id: +id }); if (!bad(r)) changed(r.data); } else { el.dataset.sure = 1; el.textContent = 'Delete for everyone?'; } }
    else if (a === 'cht-ok') {
      const l = picked(); if (!l.length) return;
      if (C.pk.add) { el.disabled = true; closeModal(); groupEdit({ p_add: l }); }
      else if (l.length === 1) { el.disabled = true; await withPerson(l[0]); }
      else { const g = $('#chtGt').value.trim(); if (g.length < 2) { toast('Give the group a name.', 'warning'); $('#chtGt').focus(); return; } el.disabled = true; const r = await rpc('chat_group', { p_title: g, p_enrolls: l }); el.disabled = false; if (bad(r)) return; await load(); show(+r.data); }
    }
    else if (a === 'cht-add') { const s = {}; rm(C.room).members.forEach(m => { s[m.e] = 1; }); picker('Add people', rm(C.room).title, { add: true, skip: s }); }
    else if (a === 'cht-rename') { if (await groupEdit({ p_title: $('#chtRn').value })) info(); }
    else if (a === 'cht-rem') { if (await groupEdit({ p_remove: [id] })) info(); }
    else if (a === 'cht-leave') { if (!el.dataset.sure) { el.dataset.sure = 1; el.textContent = 'Leave? Press again'; return; } if (bad(await rpc('chat_group_edit', { p_room: C.room, p_remove: [me()] }))) return; closeModal(); delete C.msgs[C.room]; C.room = null; await load(); goto('chat'); }
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'chtFind') { C.q = t.value; paint(); }
    else if (t.id === 'chtText') { if (!C.edit) C.draft[C.room] = t.value; grow(t); lim(); C.atI = 0; atList(); }
    else if (t.id === 'chtPf') { const q = t.value.trim().toLowerCase(); $$('#chtPick label').forEach(l => { l.hidden = !!q && l.dataset.s.indexOf(q) === -1; }); }
    else if (t.closest && t.closest('#chtPick')) { C.pick[t.value] = t.checked; tally(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && C.rx && $('#chtRx')) rxOpen(C.rx); });
  document.addEventListener('keydown', e => {
    const box = e.target.id === 'chtText' && !e.isComposing ? $('#chtAt') : null; if (!box || box.hidden) return;
    const n = C.atL.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') C.atI = (C.atI + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    else if (e.key === 'Escape') { box.hidden = true; e.preventDefault(); e.stopPropagation(); return; }
    else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); atPick(C.atI); return; }
    else return;
    e.preventDefault(); atList();
  });
  document.addEventListener('keydown', e => { if (e.target.id === 'chtText' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  window.addEventListener('focus', () => { if (ui.view === 'chat' && C.room) read(C.room); });

  const css = document.createElement('style');
  css.textContent = `.cht-f{position:relative}.cht-lim{display:flex;justify-content:space-between;gap:10px;color:var(--text-3);font-size:11.5px;margin-top:5px}.cht-lim>span{white-space:nowrap}.cht-lim>span:first-child{overflow:hidden;text-overflow:ellipsis;min-width:0}.cht-lim .bad{color:var(--danger);font-weight:600}
.cht-at{position:absolute;left:14px;bottom:calc(100% - 4px);width:min(360px,calc(100% - 28px));max-height:290px;overflow:auto;background:var(--surface);border:1px solid var(--border-strong);border-radius:12px;box-shadow:0 10px 30px rgba(10,20,40,.18);padding:5px;z-index:5}.cht-at[hidden]{display:none}.cht-at button{display:flex;align-items:center;gap:8px;width:100%;border:0;background:none;color:inherit;font:inherit;text-align:left;padding:7px 9px;border-radius:8px;cursor:pointer}.cht-at button.on,.cht-at button:hover{background:var(--primary-soft)}.cht-at b{font-weight:500;white-space:nowrap}.cht-at small{color:var(--text-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.cht-rc{display:flex;flex-wrap:wrap;gap:4px;margin:3px 2px 0}.cht-rc button{border:1px solid var(--border);background:var(--surface);color:inherit;border-radius:999px;padding:2px 9px;font:inherit;font-size:13px;line-height:20px;cursor:pointer}.cht-rc button:hover{border-color:var(--primary)}.cht-rc button.on{background:var(--primary-soft);border-color:var(--primary)}.cht-rc span{font-weight:600;font-size:12px}
.cht-rx{background:var(--surface);border:1px solid var(--border-strong);border-radius:16px;box-shadow:0 6px 20px rgba(10,20,40,.14);padding:5px 7px;margin-top:5px;max-width:100%}.cht-rx>div{display:flex;flex-wrap:wrap}.cht-rx button{border:0;background:none;font-size:21px;line-height:1;width:36px;height:36px;border-radius:10px;cursor:pointer}.cht-rx button:hover{background:var(--neutral-soft)}.cht-rx button.on{background:var(--primary-soft)}.cht-rx .cht-re{flex:none}.cht-rx small .pf-link{display:inline;width:auto;height:auto;font-size:inherit;line-height:inherit;border-radius:0}.cht-rx small .pf-link:hover{background:none}.cht-rx small{display:block;color:var(--text-3);padding:2px 6px;overflow-wrap:anywhere}
.cht-tag{color:var(--primary);font-weight:600}.cht-tag .pf-link{display:inline;white-space:normal}.cht-tag.you .pf-link:hover .pf-n{color:inherit}.cht-tag.you{background:#fde68a;color:#713f12;border-radius:5px;padding:0 4px}.cht-b.hit .cht-t{box-shadow:inset 3px 0 0 #d97706}.cht .cht-ix i.at{background:#b45309;color:#fff}
.cht{display:grid;grid-template-columns:300px minmax(0,1fr);height:calc(100dvh - 190px);min-height:380px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden}.cht-l{border-right:1px solid var(--border);display:flex;flex-direction:column;min-height:0;padding:14px 0 0}.cht-lh{display:flex;justify-content:space-between;align-items:center;padding:0 14px 12px}.cht-lh h1{font-size:var(--fs-xl);margin:0}.cht-l>.input{margin:0 14px 10px;width:auto}
.cht-rooms{overflow:auto;flex:1}.cht-i{display:flex;gap:10px;align-items:center;width:100%;padding:10px 14px;border:0;background:none;color:inherit;text-align:left;cursor:pointer;font:inherit}.cht-i:hover{background:var(--neutral-soft)}.cht-i.on{background:var(--primary-soft)}.cht-i .org-av,.cht-h .org-av,.cht-b .org-av{flex:none}.cht-it{flex:1;min-width:0;display:flex;flex-direction:column}.cht-it b{font-weight:500}.cht-i.un b{font-weight:700}.cht-it b,.cht-it>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cht-it>span,.cht-ix small{color:var(--text-3);font-size:var(--fs-sm)}.cht-ix{display:flex;flex-direction:column;align-items:flex-end;gap:3px;flex:none}.cht-ix i{background:var(--primary);color:#fff;border-radius:999px;font:600 11px/18px var(--font);padding:0 6px;min-width:18px;text-align:center}[data-theme="dark"] .cht-ix i{color:#0a1120}
.cht-s{padding:10px 14px 4px;font-size:var(--fs-sm);color:var(--text-3);font-weight:600}.cht-e{padding:14px;text-align:center}.cht-g{display:inline-flex;align-items:center;justify-content:center}.cht-r{display:flex;flex-direction:column;min-width:0;min-height:0}.cht-r>.empty{margin:auto}
.cht-h{display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--border)}.cht-ht{flex:1;min-width:0;display:flex;flex-direction:column}.cht-ht small{color:var(--text-3)}.cht-back{display:none}.cht-m{flex:1;overflow:auto;padding:14px 18px;min-height:0}.cht-old{display:block;margin:0 auto 10px}
.cht-d{text-align:center;margin:14px 0 8px}.cht-d span{font-size:var(--fs-xs);color:var(--text-3);background:var(--neutral-soft);border-radius:999px;padding:3px 12px}.cht-n{text-align:center;color:var(--text-3);font-size:var(--fs-sm);margin:8px 0}
.cht-b{display:flex;gap:8px;margin-top:12px;align-items:flex-start}.cht-b.same{margin-top:3px}.cht-gap{width:26px;flex:none}.cht-b.me{justify-content:flex-end}.cht-bb{max-width:min(72%,620px);display:flex;flex-direction:column;align-items:flex-start}.cht-b.me .cht-bb{align-items:flex-end}.cht-who{color:var(--text-3);margin:0 0 2px 4px}
.cht-t{background:var(--neutral-soft);border-radius:4px 14px 14px 14px;padding:8px 13px;white-space:pre-wrap;overflow-wrap:anywhere}.cht-b.me .cht-t{background:var(--primary-soft);border-radius:14px 4px 14px 14px}.cht-t.del{font-style:italic;color:var(--text-3)}.cht-q{border-left:3px solid var(--primary);padding:2px 8px;margin-bottom:5px;font-size:var(--fs-sm);color:var(--text-3);white-space:normal}
.cht-tm{color:var(--text-3);font-size:11.5px;margin:2px 4px 0;min-height:18px}.cht-a{opacity:0;margin-left:6px}.cht-b:hover .cht-a,.cht-b:focus-within .cht-a{opacity:1}@media(hover:none){.cht-a{opacity:1}}.cht-a button{border:0;background:none;color:var(--primary);font:inherit;cursor:pointer;padding:2px 5px}.cht-seen{text-align:right;color:var(--text-3);font-size:var(--fs-xs);min-height:16px}
.cht-f{border-top:1px solid var(--border);padding:10px 72px 10px 14px}.cht-b.me .cht-tm{display:flex;flex-direction:row-reverse}.cht-b.me .cht-a{margin:0 6px 0 0}.cht-f p{margin:4px}.cht-w{display:flex;gap:8px;align-items:flex-end}.cht-w textarea{flex:1;min-width:0;resize:none;max-height:150px;border:1px solid var(--border-strong);border-radius:12px;padding:9px 12px;font:inherit;background:var(--surface);color:var(--text)}.cht-c{display:flex;align-items:center;gap:8px;background:var(--neutral-soft);border-radius:10px;padding:4px 6px 4px 12px;margin-bottom:8px;font-size:var(--fs-sm)}.cht-c span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cht-emo{display:flex;flex-wrap:wrap;gap:2px;margin-bottom:8px}.cht-emo[hidden],#chtGn[hidden]{display:none}.cht-emo button{border:0;background:none;font-size:20px;width:36px;height:36px;cursor:pointer;border-radius:8px}.cht-emo button:hover{background:var(--neutral-soft)}.cht-pick{max-height:300px}.cht-rn{display:flex;gap:8px}.cht-rn .input{flex:1;min-width:0}.cht-mm>div{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--border)}.cht-mm span{display:flex;gap:8px;align-items:center}
@media(max-width:760px){.cht-lim>span:first-child,.cht-cw{display:none}.cht-lim>span:last-child{white-space:nowrap;text-align:left}.cht{grid-template-columns:minmax(0,1fr)}.cht.open .cht-l,.cht:not(.open) .cht-r{display:none}.cht-back{display:inline-flex}.cht-bb{max-width:84%}.cht-l{border-right:0}.cht-w .btn span{display:none}.cht-l{min-width:0}}@media(max-width:480px){#tourBtn{display:none}}`;
  document.head.appendChild(css);

  VIEWS.chat = { title: 'Chat', render };
  if (!NAV[0].items.some(i => i.view === 'chat')) NAV[0].items.splice(NAV[0].items.findIndex(i => i.view === 'showcause'), 0, { view: 'chat', label: 'Chat', icon: 'chat' });
  Object.assign(C, { load, tick, count, fit, withPerson, badgeUp });
})();
