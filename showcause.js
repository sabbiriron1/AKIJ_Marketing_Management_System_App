/* =========================================================================
   Showcause — loaded after kpiscore.js, before maya.js.
   A supervisor, System Admin, Strategic Planning manager or the CBDO asks a
   person or a whole team to explain something by a deadline. Everyone is told
   who received it and why; the details and the defence stay between the person,
   the sender, the people above them, Strategic Planning, the CBDO and the admin.
   Each showcause left undefended is a negative mark: -5 on that month's MMS score. Strategic Planning
   gains 5 each, after the CBDO (or a System Admin who did not send or reject it) confirms: mms_score.sql.
   Rules live in the database: supabase/showcause_chat.sql.
   ========================================================================= */
(function () {
  'use strict';
  const POINTS = 5;
  const X = window.SHOWC = { points: POINTS, data: null, missing: false, err: '', busy: null, tab: '', form: null };
  const CATS = { unauthorised: 'Unauthorised work', late: 'Late work or report', absence: 'Absence or attendance', quality: 'Quality of work', conduct: 'Conduct', other: 'Other' };
  const ST = { waiting: ['Waiting for the defence', 'warning'], replied: ['Defended, waiting for the decision', 'info'], approved: ['Defence approved', 'success'], rejected: ['Defence rejected', 'danger'], withdrawn: ['Withdrawn', 'neutral'] };

  /* an open envelope with a warning letter, drawn for MMS */
  const mark = n => `<svg class="shc-ic" width="${n || 40}" height="${n || 40}" viewBox="0 0 100 100" aria-hidden="true"><defs><clipPath id="shcC"><circle cx="50" cy="50" r="48"/></clipPath></defs>
    <circle cx="50" cy="50" r="48" fill="#dc2f24"/><path clip-path="url(#shcC)" d="M70 25 110 65V110H60L25 76Z" fill="#a81f17" opacity=".7"/>
    <path d="M25 47 50 30l25 17v26a4 4 0 0 1-4 4H29a4 4 0 0 1-4-4Z" fill="#fde4e1"/><rect x="31" y="21" width="38" height="42" rx="4" fill="#fff"/>
    <path d="M42 28v14" stroke="#dc2f24" stroke-width="6" stroke-linecap="round"/><circle cx="42" cy="51" r="3.4" fill="#dc2f24"/>
    <path d="M52 31h11M52 39h11M52 47h7" stroke="#f0a39c" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M25 48 50 65l25-17v25a4 4 0 0 1-4 4H29a4 4 0 0 1-4-4Z" fill="#fff"/><path d="m27 75.500 17-14.500M73 75.500 56 61M25 48l25 17 25-17" fill="none" stroke="#dc2f24" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  ICON_PATHS.showcause = '<path d="M5.500 11.800V4.600A1.600 1.600 0 0 1 7.100 3h9.800a1.600 1.600 0 0 1 1.600 1.600v7.200"/><path d="M12 6v3.600M12 12.300v.01" stroke-width="2.100"/><path d="M3 11.200l9 5.400 9-5.400v7.700a2.100 2.100 0 0 1-2.100 2.100H5.100A2.100 2.100 0 0 1 3 18.900z" fill="currentColor"/>';

  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !isGuest() && !!cloud.sb;
  const me = () => cloud.me.enroll;
  const D = () => X.data || { any: false, notices: [], cases: [], seen: null };
  const emp = en => rosterBy('enroll', en);
  const nm = en => (emp(en) || {}).name || nameOfEnroll(en) || en;
  const wh = t => new Date(t).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  const after = (a, b) => !!a && (!b || new Date(a) > new Date(b));
  const isOver = c => new Date(c.due_at) < new Date();
  const people = n => n + (n === 1 ? ' person' : ' people');
  function left(t) {
    const m = Math.round((new Date(t) - Date.now()) / 60000), a = Math.abs(m);
    const s = a < 60 ? a + ' min' : a < 2880 ? Math.round(a / 60) + ' hours' : Math.round(a / 1440) + ' days';
    return m >= 0 ? s + ' left' : s + ' late';
  }
  const has = c => c.status !== 'withdrawn' && (c.mark || (c.status === 'waiting' && isOver(c)));   /* the deadline may pass while the page is open */

  /* ---------- who may send, and to whom ---------- */
  function under(e) {
    const seen = {}; let x = e;
    while (x && !seen[x.enroll]) { seen[x.enroll] = 1; if (reportsToEnroll(x, cloud.me)) return true; x = supervisorOf(x); }
    return false;
  }
  function pool() {
    if (!on()) return [];
    return cloud.roster.filter(e => e.active !== false && !/^guest:/.test(e.enroll) && e.enroll !== me() && (D().any || under(e))).sort((a, b) => a.name.localeCompare(b.name));
  }
  const canSend = () => !!X.data && pool().length > 0;
  function teams() {
    const p = pool(), out = [];
    if (p.some(under)) out.push({ k: 'mine', label: 'My whole team', list: p.filter(under) });
    if (D().any) Object.keys(FN_KEYS).forEach(k => { const l = p.filter(e => e.function_key === k); if (l.length) out.push({ k, label: FN_KEYS[k], list: l }); });
    return out;
  }

  /* ---------- lists ---------- */
  const mine = () => D().cases.filter(c => c.enroll === me());
  const waiting = () => mine().filter(c => c.status === 'waiting');
  const decides = c => c.enroll !== me() && (c.by === me() || isAdmin());
  const toDecide = () => D().cases.filter(c => c.status === 'replied' && c.by === me() && c.enroll !== me());
  const newNotices = () => D().notices.filter(n => n.by !== me() && (n.to || []).indexOf(me()) === -1 && after(n.at, D().seen));
  const results = () => mine().filter(c => ['approved', 'rejected', 'withdrawn'].indexOf(c.status) !== -1 && after(c.decided_at, D().seen));
  const count = () => on() && X.data ? waiting().length + toDecide().length + gainTodo().length + newNotices().length + results().length : 0;
  /* the negative marks of a person: in a month, or all */
  const marks = (en, month) => D().cases.filter(c => c.enroll === en && has(c) && (!month || c.month === month));

  /* ---------- load: with the bell (every minute, or every 20 seconds without live updates) ---------- */
  const sig = () => JSON.stringify([D().any, D().seen, D().notices.map(n => n.id + '.' + (n.to || []).length), D().cases.map(c => [c.id, c.status, c.defence, c.decision_note, c.score, has(c), (gainOf(c) || {}).ok])]);
  async function load(notify) {
    if (!on()) return;
    if (X.busy) return X.busy;
    X.busy = (async () => {
      const who = me(), before = X.data, b = sig(), r = await cloud.sb.rpc('showcause_list');
      if (who !== me()) return;
      if (r.error) { X.missing = /showcause_list|schema cache|could not find|does not exist/i.test(r.error.message || ''); X.err = X.missing ? '' : r.error.message || 'Could not load the showcauses.'; return; }
      X.missing = false; X.err = ''; X.data = r.data || null;
      if (!X.data) return;
      if (X.data.cases.some(has)) await loadGains(); else X.gains = {};
      if (before && notify) tell(before);
      strip(); maya();
      if (!X.ch) live();
      if (b !== sig()) redraw();
    })();
    try { await X.busy; } finally { X.busy = null; }
  }
  const ready = async () => { if (on() && !X.data && !X.missing) { try { await load(); } catch (e) { /* the score is shown without it */ } } };
  function tell(old) {
    const known = {}, st = {}, msgs = [];
    old.notices.forEach(n => { known[n.id] = 1; }); old.cases.forEach(c => { st[c.id] = c.status; });
    mine().filter(c => !st[c.id] && c.status === 'waiting').forEach(c => msgs.push('You are showcased from ' + nm(c.by) + ': ' + c.reason));
    newNotices().filter(n => !known[n.id]).forEach(n => msgs.push(noticeText(n)));
    D().cases.filter(c => c.by === me() && c.status === 'replied' && st[c.id] === 'waiting').forEach(c => msgs.push(nm(c.enroll) + ' defended the showcause “' + c.reason + '”'));
    mine().filter(c => st[c.id] && st[c.id] !== c.status && c.decided_at && c.status !== 'replied').forEach(c => msgs.push('Showcause “' + c.reason + '”: ' + ST[c.status][0].toLowerCase()));
    if (msgs.length) { toast(msgs.slice(0, 3).join(' · ') + ' — press the Showcause icon at the top to see.', 'warning'); if (typeof desktopNotify === 'function') desktopNotify(msgs, 'shc'); }
  }
  function live() {
    if (typeof cloud.sb.channel !== 'function') return;
    let t;
    try {
      X.ch = cloud.sb.channel('showcause-' + me()).on('postgres_changes', { event: '*', schema: 'public', table: 'showcause_cases' }, () => { clearTimeout(t); t = setTimeout(() => load(true).then(renderOrdersBell), 400); });
      X.ch.subscribe();
    } catch (e) { /* checked with the bell anyway */ }
  }
  function redraw() {
    if (document.body.classList.contains('modal-open')) return;
    if (ui.view === 'showcause' || (ui.view === 'kpi' && /score/i.test(ui.tabs.kpi || ''))) renderView();
  }

  /* the sender marks each defence from 1 to 5; it is shown, and does not change the MMS score */
  const MK = { 1: 'Very weak', 2: 'Weak', 3: 'Fair', 4: 'Good', 5: 'Very good' };
  const mkBadge = c => c.score && c.decided_at && c.status !== 'withdrawn' ? ' ' + badge('Defence mark ' + c.score + '/5 · ' + MK[c.score], c.score > 3 ? 'success' : c.score === 3 ? 'warning' : 'danger') : '';

  /* ---------- the red strip on every page, until the person has replied ---------- */
  function strip() {
    let el = $('#shcStrip'); const w = waiting(), v = $('#view');
    if (!w.length || !v) { if (el) { el.remove(); if (window.CHAT) CHAT.fit(); } return; }
    if (!el) { el = document.createElement('div'); el.id = 'shcStrip'; el.setAttribute('role', 'alert'); v.parentNode.insertBefore(el, v); }
    const c = w.slice().sort((a, b) => a.due_at.localeCompare(b.due_at))[0];
    const h = `${mark(34)}<div class="shc-strip-t"><b>You are showcased from ${esc(nm(c.by))}</b><span>${esc(c.reason)} · ${isOver(c) ? 'the deadline has passed (' + left(c.due_at) + ')' : 'reply by ' + esc(wh(c.due_at)) + ' (' + left(c.due_at) + ')'}${w.length > 1 ? ' · and ' + (w.length - 1) + ' more' : ''}</span></div><button type="button" class="btn sm shc-def" data-action="shc-defend" data-id="${c.id}">Defend now</button>`;
    if (el._h !== h) { el._h = h; el.innerHTML = h; if (window.CHAT) CHAT.fit(); }
  }
  /* MAYA says it: at once for a new showcause, then once a day until the person replies */
  function maya() {
    if (!window.MAYA || !MAYA.tell) return;
    const key = 'shc.maya.' + me(), day = new Date().toDateString(); let told = {};
    try { told = JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) { /* tell again */ }
    const c = waiting().find(x => told[x.id] !== day), d = c ? null : toDecide().find(x => told['d' + x.id] !== day);   /* d: a defence this person has to read */
    if (!(c || d) || document.body.classList.contains('modal-open')) return;
    const f = document.activeElement;
    if (f && f !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return;   /* not while typing: tried again with the next check */
    const keep = k => { told[k] = day; try { localStorage.setItem(key, JSON.stringify(told)); } catch (e) { /* ignore */ } };
    if (d) { if (MAYA.tell(defenceSay(d), [readChip(d)].concat(toDecide().length > 1 ? [defencesChip()] : [])) !== false) keep('d' + d.id); return; }
    const bn = MAYA.lang && MAYA.lang() === 'bn', by = esc(nm(c.by)), late = isOver(c);
    const ok = MAYA.tell(bn ? `⚠️ <b>${by}</b> আপনাকে showcause করেছেন।<br>কারণ: ${esc(c.reason)}<br>${late ? 'উত্তর দেওয়ার সময় শেষ হয়ে গেছে।' : 'উত্তর দেওয়ার শেষ সময়: ' + esc(wh(c.due_at)) + '।'}`
      : `⚠️ <b>You are showcased from ${by}.</b><br>Reason: ${esc(c.reason)}<br>${late ? 'The deadline has passed. Reply now and ask the sender to accept it.' : 'Reply by ' + esc(wh(c.due_at)) + '.'}`,
      [{ label: '🛡️ Defend now', run: () => { if (MAYA.close) MAYA.close(); openDefend(c.id); } }]);
    if (ok === false) return;
    keep(c.id);
  }
  /* MAYA's buttons for the sender, and her answers when someone writes "showcause" to her */
  const isBn = () => !!(window.MAYA && MAYA.lang && MAYA.lang() === 'bn');
  const act = (label, fn) => ({ label, run: () => { if (MAYA.close) MAYA.close(); fn(); } });
  const readChip = c => act((isBn() ? '⭐ নম্বর ও সিদ্ধান্ত দিন: ' : '⭐ Mark and decide: ') + nm(c.enroll), () => openDecide(c.id));
  const defencesChip = () => ({ label: (isBn() ? '📖 সব উত্তর দেখান' : '📖 Show all defences') + ' (' + toDecide().length + ')', run: () => MAYA.tell(...defencesSay()) });
  const cut = (s, n) => esc(s.length > n ? s.slice(0, n).trim() + '…' : s);
  const defenceSay = c => (isBn() ? `🛡️ <b>${esc(nm(c.enroll))}</b> আপনার showcause-এর উত্তর দিয়েছেন।<br>কারণ: ${esc(c.reason)}<br><br>“${cut(c.defence || '', 500)}”<br><br>১ থেকে ৫ নম্বর দিন, তারপর গ্রহণ বা বাতিল করুন।`
    : `🛡️ <b>${esc(nm(c.enroll))}</b> defended your showcause.<br>Reason: ${esc(c.reason)}<br><br>“${cut(c.defence || '', 500)}”<br><br>Mark it from 1 to 5, then approve or reject it.`);
  function defencesSay() {
    const l = toDecide(); if (!l.length) return [isBn() ? 'এখন কোনো উত্তর আপনার সিদ্ধান্তের অপেক্ষায় নেই।' : 'No defence is waiting for your decision now.', [act(isBn() ? '📋 আমার পাঠানো' : '📋 Sent by me', () => goto('showcause/sent'))]];
    return [l.slice(0, 5).map(c => `🛡️ <b>${esc(nm(c.enroll))}</b> · ${esc(c.reason)}<br>“${cut(c.defence || '', 220)}”`).join('<br><br>'), l.slice(0, 5).map(readChip).concat(l.length > 5 ? [act('📋 ' + l.length + (isBn() ? 'টি উত্তর' : ' defences'), () => goto('showcause/sent'))] : [])];
  }
  function mayaMenu(text) {
    if (!on() || !X.data) return null;
    const bn = isBn(), chips = [], w = waiting(), q = ' ' + String(text || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ') + ' ';
    /* the words after "showcause" may name people: those with the most matching words */
    const SKIP = {}; 'md mst mr mrs ms to me my of in is do it an no so or the and for show all who officer'.split(' ').forEach(x => { SKIP[x] = 1; });
    const hit = canSend() ? pool().map(e => ({ e, s: e.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(x => x.length > 1 && !SKIP[x] && q.indexOf(' ' + x + ' ') !== -1).length + (q.indexOf(' ' + e.enroll + ' ') !== -1 ? 9 : 0) })).filter(x => x.s) : [];
    const top = Math.max(0, ...hit.map(x => x.s)), named = hit.filter(x => x.s === top);
    if (/defen[cs]e|repl(y|ies|ied)|answer|উত্তর/.test(q) && !w.length && !named.length && canSend()) { const r = defencesSay(); return { html: r[0], chips: r[1] }; }
    w.forEach(c => chips.push(act((bn ? '🛡️ উত্তর দিন: ' : '🛡️ Defend: ') + c.reason.slice(0, 40), () => openDefend(c.id))));
    named.slice(0, 5).forEach(x => chips.push(act('📨 ' + (bn ? 'Showcause করুন: ' : 'Showcause ') + x.e.name, () => openNew(x.e.enroll))));
    if (canSend() && !named.length) { chips.push(act(bn ? '📨 কর্মীকে showcause করুন' : '📨 Showcause an employee', () => openNew())); if (teams().length) chips.push(act(bn ? '👥 টিমকে showcause করুন' : '👥 Showcause a team', () => openNew(null, true))); }
    if (toDecide().length) chips.push(defencesChip());
    if (D().cases.some(c => c.by === me() && c.enroll !== me())) chips.push(act(bn ? '📋 আমার পাঠানো' : '📋 Sent by me', () => goto('showcause/sent')));
    chips.push(act(bn ? '🔔 সব নোটিশ' : '🔔 All notices', () => goto('showcause/all')));
    const html = w.length ? (bn ? `আপনার <b>${w.length}</b>টি showcause-এর উত্তর বাকি।` : `You have <b>${w.length}</b> showcause${w.length > 1 ? 's' : ''} to defend.`)
      : named.length ? (bn ? 'কাকে showcause করবেন? বাটন চাপুন।' : named.length > 1 ? 'Which person do you mean?' : 'Press the button, then write the reason and the deadline.')
      : canSend() ? (bn ? 'কী করতে চান?' : 'I can help you send a showcause, or read and mark the defences.') + (toDecide().length ? (bn ? ` <b>${toDecide().length}</b>টি উত্তর অপেক্ষায় আছে।` : ` <b>${toDecide().length}</b> defence${toDecide().length > 1 ? 's wait' : ' waits'} for you.`) : '')
      : (bn ? 'আপনার কোনো showcause নেই।' : 'You have no showcause to answer. Only supervisors, Strategic Planning managers, the CBDO and the System Admin can send one.');
    return { html, chips };
  }

  /* ---------- pieces ---------- */
  /* a short message names everyone up to 12 people; the list in the app always names everyone */
  function toText(n) { const l = n.to || []; return n.team ? n.team + ' (' + people(l.length) + ')' : l.length > 12 ? people(l.length) : l.map(nm).join(', '); }
  const toList = n => { const l = (n.to || []).slice().sort((a, b) => nm(a).localeCompare(nm(b))); return `<div class="shc-to"><span>To ${n.team ? esc(n.team) + ', ' : ''}${people(l.length)}:</span>${l.map(e => `<i${e === me() ? ' class="me"' : ''}>${personLink(e)}</i>`).join('')}</div>`; };
  function noticeText(n) { return nm(n.by) + ' sent a showcause to ' + toText(n) + ': ' + n.reason; }
  const badges = c => { const s = ST[c.status]; return (c.status === 'waiting' && isOver(c) ? badge('Not defended in time', 'danger') : badge(s[0], s[1])) + (has(c) ? ' ' + badge('Negative mark −' + POINTS, 'danger') : '') + mkBadge(c); };
  function caseBody(c) {
    return `<p class="shc-det">${linkify(c.details)}</p>
      ${c.defence ? `<div class="shc-q"><b>${c.enroll === me() ? 'Your defence' : 'Defence'}</b> <small class="muted">${esc(wh(c.replied_at))}${after(c.replied_at, c.due_at) ? ' · after the deadline' : ''}</small><p>${linkify(c.defence)}</p></div>` : ''}
      ${c.decided_at ? `<div class="shc-q ${c.status}"><b>${esc(ST[c.status][0])}</b> <small class="muted">${esc(nm(c.decided_by))} · ${esc(wh(c.decided_at))}</small>${c.decision_note ? `<p>${linkify(c.decision_note)}</p>` : ''}</div>` : ''}`;
  }
  const btn = (a, id, label, cls) => `<button type="button" class="btn sm ${cls || ''}" data-action="${a}" data-id="${id}">${esc(label)}</button>`;
  function caseBtns(c) {
    if (c.enroll === me()) return c.status === 'waiting' ? btn('shc-defend', c.id, 'Defend', 'primary') : c.status === 'replied' ? btn('shc-defend', c.id, 'Correct my defence') : '';
    if (!decides(c)) return '';
    return c.status === 'replied' ? btn('shc-dec', c.id, 'Mark and decide', 'primary')
      : c.status === 'approved' || c.status === 'rejected' ? btn('shc-dec', c.id, 'Change the mark or decision')
      : c.status === 'waiting' ? btn('shc-wd', c.id, 'Withdraw for this person') : '';
  }
  /* points for Strategic Planning: waiting for, or given by, the CBDO or a System Admin */
  const gainOf = c => (X.gains || {})[c.id];
  const gainTodo = () => D().cases.filter(c => { const g = gainOf(c); return g && g.can && g.ok == null; });
  async function loadGains() { if (!on() || !(isCbdo() || isAdmin() || isStrategic())) { X.gains = {}; return; } const r = await cloud.sb.rpc('showcause_gain_list').then(x => x, e => ({ error: e })); X.gains = r.error ? {} : r.data || {}; }
  function gainHtml(c) {
    const g = has(c) && gainOf(c); if (!g) return '';
    return `<div class="shc-q shc-gain"><b>Points for Strategic Planning</b><p>${g.ok == null ? `${g.can ? 'Confirm to give 5 points to each member of Strategic Planning for ' + esc(KM(c.month)) + '.' : 'Waiting for the CBDO, or a System Admin who did not send or reject this showcause.'}` : g.ok ? `Confirmed by ${esc(nm(g.by))}: 5 points each for ${people(g.n)}.` : `Refused by ${esc(nm(g.by))}: nobody gains points.`}</p>${g.can ? `<div class="shc-b">${g.ok === true ? '' : btn('shc-gain-ok', c.id, 'Give the points', 'primary')}${g.ok === false ? '' : btn('shc-gain-no', c.id, 'Do not give')}</div>` : ''}</div>`;
  }
  function card(c, own) {
    return `<div class="card shc-card${has(c) ? ' bad' : ''}">
      <div class="shc-h">${own ? mark(44) : avatarHtml(c.enroll, nm(c.enroll))}<div><div class="shc-t">${own ? 'You are showcased from ' + personLink(c.by, null, true) : personLink(c.enroll, null, true) + ' <small class="muted">from ' + esc(c.by === me() ? 'you' : nm(c.by)) + '</small>'}</div>
        <div class="shc-r">${esc(c.reason)}</div><div class="shc-m">${badges(c)} <span>${esc(CATS[c.category] || '')} · sent ${esc(wh(c.at))} · reply by ${esc(wh(c.due_at))}${c.status === 'waiting' ? ' (' + left(c.due_at) + ')' : ''}</span></div></div></div>
      ${caseBody(c)}${gainHtml(c)}<div class="shc-b">${caseBtns(c)}</div></div>`;
  }
  function sentCard(id) {
    const l = D().cases.filter(c => c.showcause_id === id && c.enroll !== me()), a = l[0], open = l.filter(c => c.status !== 'withdrawn');
    const n = s => l.filter(c => c.status === s).length;
    return `<div class="card shc-card"><div class="shc-h">${mark(44)}<div><div class="shc-r">${esc(a.reason)}</div>
      <div class="shc-m"><span>${a.team ? 'To team: ' + esc(a.team) + ' · ' : ''}${people(open.length)} · ${n('replied')} to decide · ${n('waiting')} not replied · reply by ${esc(wh(a.due_at))}</span></div></div>
      ${open.length && l.length > 1 ? `<button type="button" class="btn sm danger-hover shc-all" data-action="shc-wdall" data-id="${id}">Withdraw all</button>` : ''}</div>
      <p class="shc-det">${linkify(a.details)}</p>
      ${l.map(c => `<div class="shc-p"><div class="shc-ph">${personLink(c.enroll)}<span>${badges(c)}</span></div>${c.defence || c.decided_at ? caseBody(Object.assign({}, c, { details: '' })).replace('<p class="shc-det"></p>', '') : ''}${gainHtml(c)}<div class="shc-b">${caseBtns(c)}</div></div>`).join('')}</div>`;
  }

  /* ---------- the page ---------- */
  function render() {
    const send = canSend() ? `<button type="button" class="btn primary" data-action="shc-new">${icon('send', 15)}<span>Send a showcause</span></button>` : '';
    const head = pageHead('Discipline', 'Showcause', 'A written request to explain something by a deadline. Reply inside MMS; the sender approves or rejects your defence.', send);
    if (!on()) return head + emptyState('shield', 'Sign in to see this', 'Showcauses are for people on the team list.');
    if (X.missing) return head + `<div class="callout mt-16">${icon('alert', 18)}<div>Not switched on yet: the System Admin runs supabase/showcause_chat.sql in Supabase first.</div></div>`;
    if (X.err && !X.data) return head + `<div class="callout mt-16">${icon('alert', 18)}<div>${esc(X.err)}</div></div>`;
    if (!X.data) { load().then(() => { if (ui.view === 'showcause') renderView(); }); return head + '<p class="muted">Loading…</p>'; }
    const m = mine().filter(c => c.status !== 'withdrawn'), sent = [...new Set(D().cases.filter(c => c.by === me() && c.enroll !== me()).map(c => c.showcause_id))];
    const others = D().cases.filter(c => c.enroll !== me() && c.by !== me() && c.status !== 'withdrawn');
    const watch = isAdmin() || isStrategic() || isCbdo() || mySubordinates().length > 0;
    const N = (t, n) => t + (n ? ' (' + n + ')' : '');
    const tabs = [{ id: 'me', label: N('For me', waiting().length) }].concat(canSend() || sent.length ? [{ id: 'sent', label: N('Sent by me', toDecide().length) }] : [],
      watch ? [{ id: 'team', label: N('Sent by others', gainTodo().filter(c => c.by !== me()).length) }, { id: 'marks', label: 'Negative marks' }] : [], [{ id: 'all', label: N('All notices', newNotices().length) }]);
    let t = activeTab('showcause', waiting().length || !toDecide().length ? 'me' : 'sent'); if (!tabs.some(x => x.id === t)) t = 'me';
    let body;
    if (t === 'sent') body = sent.length ? sent.map(sentCard).join('') : emptyState('showcause', 'You have not sent a showcause', 'Press “Send a showcause” to ask a person or a team to explain something.');
    else if (t === 'team') body = others.length ? others.map(c => card(c, false)).join('') : emptyState('check', 'Nothing here', 'Showcauses other people sent to the employees you may see appear here.');
    else if (t === 'marks') body = marksHtml();
    else if (t === 'all') { body = D().notices.length ? `<div class="card shc-list">${D().notices.map(noticeRow).join('')}</div>` : emptyState('check', 'No showcauses', 'Nobody received a showcause in the last 60 days.'); if (newNotices().length || results().length) setTimeout(seen, 1200); }
    else { body = m.length ? m.map(c => card(c, true)).join('') : emptyState('check', 'No showcause for you', 'If you receive one, it appears here with a Defend button.'); if (results().length && !newNotices().length) setTimeout(seen, 1200); }
    const k = marks(me());
    return head + (k.length ? `<div class="callout danger shc-note">${icon('alert', 18)}<div><b>You have ${k.length} negative mark${k.length > 1 ? 's' : ''}.</b> Each takes ${POINTS} points off your MMS score of the month the showcause was sent. If the decision changes to approved, the points come back.</div></div>` : '') + renderTabs('showcause', tabs, t) + `<div class="mt-16 shc-body">${body}</div>`;
  }
  const noticeRow = n => `<div class="shc-n shc-nn${newNotices().indexOf(n) !== -1 ? ' new' : ''}">${mark(32)}<div><b>${esc(n.reason)}</b><span>From ${personLink(n.by, null, true)}</span>${toList(n)}<small>${esc(CATS[n.category] || '')} · ${esc(wh(n.at))} · reply by ${esc(wh(n.due_at))}</small></div></div>`;
  function marksHtml() {
    const by = {}; D().cases.filter(has).forEach(c => { (by[c.enroll] = by[c.enroll] || []).push(c); });
    const l = Object.keys(by).filter(e => e !== me()).sort((a, b) => by[b].length - by[a].length || nm(a).localeCompare(nm(b)));
    return l.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Person</th><th class="num">Marks</th><th>Showcauses</th></tr></thead><tbody>${l.map(e => `<tr><td>${personLink(e)}</td><td class="num"><b>${by[e].length}</b></td><td>${by[e].map(c => esc(c.reason) + ' <small class="muted">' + esc(KM(c.month)) + ', −' + POINTS + '</small>').join('<br>')}</td></tr>`).join('')}</tbody></table></div>`
      : emptyState('check', 'No negative marks', 'Nobody you may see has an undefended showcause.');
  }
  const KM = m => new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
  function seen() {
    if (!X.data || !(newNotices().length || results().length)) return;
    X.data.seen = new Date().toISOString(); renderOrdersBell();
    cloud.sb.rpc('showcause_mark_seen').then(() => {}, () => {});
  }
  /* the employee's profile */
  function profileHtml(en) {
    if (!X.data || !on()) return '';
    const l = D().cases.filter(c => c.enroll === en && c.status !== 'withdrawn'), k = l.filter(has);
    if (!l.length) return '';
    return (k.length ? badge(k.length + ' negative mark' + (k.length > 1 ? 's' : '') + ' (−' + POINTS + ' each)', 'danger') : badge('No negative mark', 'success'))
      + l.map(c => `<div class="shc-pf">${esc(c.reason)} <small class="muted">${esc(KM(c.month))} · ${esc(c.status === 'waiting' && isOver(c) ? 'Not defended in time' : ST[c.status][0])}${c.score ? ' · defence mark ' + c.score + '/5' : ''}</small></div>`).join('');
  }

  /* ---------- the bell ---------- */
  function tabHtml() {
    if (!X.data) return { tools: '', body: emptyState('showcause', X.missing ? 'Not switched on yet' : 'Loading…', X.missing ? 'The System Admin runs supabase/showcause_chat.sql first.' : '') };
    const row = (ic, a, b, x) => `<div class="shc-n new">${ic}<div><b>${a}</b><span>${b}</span></div><div class="shc-b">${x}</div></div>`;
    const h = waiting().map(c => row(mark(32), 'You are showcased from ' + esc(nm(c.by)), esc(c.reason) + ' · reply by ' + esc(wh(c.due_at)), btn('shc-defend', c.id, 'Defend', 'primary')))
      .concat(toDecide().map(c => row(avatarHtml(c.enroll, nm(c.enroll)), esc(nm(c.enroll)) + ' replied', esc(c.reason), btn('shc-dec', c.id, 'Read and mark', 'primary'))),
        gainTodo().map(c => row(avatarHtml(c.enroll, nm(c.enroll)), 'Points for Strategic Planning', esc(nm(c.enroll)) + ' has a negative mark: ' + esc(c.reason), btn('shc-open', c.by === me() ? 'sent' : 'team', 'Confirm or refuse', 'primary'))),
        results().map(c => row(mark(32), esc(ST[c.status][0]), esc(c.reason) + (c.decision_note ? ' · ' + esc(c.decision_note) : ''), btn('shc-open', 'me', 'Open'))),
        D().notices.map(noticeRow));
    if (newNotices().length || results().length) setTimeout(seen, 2500);
    return { tools: canSend() ? `<button type="button" class="btn sm primary" data-action="shc-new">Send a showcause</button>` : '', body: h.length ? h.join('') : emptyState('check', 'No showcauses', 'Nobody received a showcause in the last 60 days.') };
  }

  /* ---------- pop-outs ---------- */
  function modal(title, sub, body, foot, lg) {
    $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal ${lg ? 'lg' : ''}" id="shcModal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-head"><div class="shc-h">${mark(44)}<div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div></div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <div class="modal-body">${body}<p class="shc-err" id="shcErr" role="alert"></p></div><div class="modal-foot"><button type="button" class="btn" data-action="close-modal">Cancel</button>${foot}</div></div></div>`;
    document.body.classList.add('modal-open');
  }
  const caseOf = id => D().cases.find(c => String(c.id) === String(id));
  function openDefend(id) {
    const c = caseOf(id); if (!c || c.enroll !== me()) return;
    modal('Defend this showcause', 'From ' + nm(c.by) + ' · reply by ' + wh(c.due_at) + ' (' + left(c.due_at) + ')',
      `<div class="shc-r">${esc(c.reason)}</div><p class="shc-det">${linkify(c.details)}</p>${isOver(c) ? `<div class="callout danger">${icon('alert', 18)}<div>The deadline has passed, so this counts as a negative mark. It goes away if ${esc(nm(c.by))} approves your defence.</div></div>` : ''}
       <div class="field"><label for="shcDef">Your defence</label><textarea id="shcDef" rows="7" maxlength="4000" placeholder="Explain what happened and why. Paste links to your proof.">${esc(c.defence || '')}</textarea></div>`,
      `<button type="button" class="btn primary" data-action="shc-defend-send" data-id="${c.id}">Send my defence</button>`);
    $('#shcDef').focus();
    if (!c.opened_at) { c.opened_at = new Date().toISOString(); cloud.sb.rpc('showcause_mark_seen', { p_case: c.id }).then(() => {}, () => {}); }
  }
  function openDecide(id) {
    const c = caseOf(id); if (!c || !decides(c) || !c.defence) return;
    modal('Mark this defence', nm(c.enroll) + ' · ' + c.reason,
      `<p class="shc-det">${linkify(c.details)}</p><div class="shc-q"><b>Defence</b> <small class="muted">${esc(wh(c.replied_at))}${after(c.replied_at, c.due_at) ? ' · after the deadline' : ''}</small><p>${linkify(c.defence || '')}</p></div>
       <fieldset class="shc-mk"><legend>Your mark for this defence</legend>${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="shcMk" value="${n}"${c.score === n ? ' checked' : ''}><span><b>${n}</b>${MK[n]}</span></label>`).join('')}</fieldset>
       <div class="field mt-12"><label for="shcNote">Note to ${esc(nm(c.enroll))} (needed if you reject)</label><textarea id="shcNote" rows="3" maxlength="2000">${esc(c.decision_note || '')}</textarea></div>
       <p class="muted small">Approve: no negative mark stays. Reject: a negative mark goes on the profile and ${POINTS} points come off the MMS score of ${esc(KM(c.month))}. The mark from 1 to 5 does not change the score.</p>`,
      `<button type="button" class="btn danger-hover" data-action="shc-decide" data-id="${c.id}" data-ok="">Reject</button><button type="button" class="btn primary" data-action="shc-decide" data-id="${c.id}" data-ok="1">Approve</button>`);
    const r = $('#shcModal input[name=shcMk]:checked') || $('#shcModal .modal-head [data-action=close-modal]'); if (r) r.focus({ focusVisible: false });
  }
  function openWithdraw(sid, cid) {
    const l = D().cases.filter(c => c.showcause_id === sid && (!cid || c.id === cid));
    modal('Withdraw this showcause?', l[0].reason, `<p>${cid ? esc(nm(l[0].enroll)) + ' no longer has to reply.' : people(l.length) + ' no longer have to reply.'} Any negative mark from it goes away.</p>`,
      `<button type="button" class="btn danger-solid" data-action="shc-withdraw" data-id="${sid}" data-case="${cid || ''}">Withdraw</button>`);
  }
  const localDt = d => { const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  function openNew(enroll, team) {
    if (!canSend()) return;
    if ($('#pfRoot')) $('#pfRoot').innerHTML = '';
    const f = X.form = { aud: team && teams().length ? 'team' : 'people', pick: {}, team: (teams()[0] || {}).k || '' };
    if (enroll) f.pick[enroll] = 1;
    const due = new Date(Date.now() + 2 * 864e5); due.setMinutes(0, 0, 0);
    modal('Send a showcause', 'The person must reply inside MMS before the deadline',
      `<div class="shc-seg" role="radiogroup" aria-label="Send to"><label><input type="radio" name="shcAud" value="people"${f.aud === 'people' ? ' checked' : ''}> People</label>${teams().length ? '<label><input type="radio" name="shcAud" value="team"' + (f.aud === 'team' ? ' checked' : '') + '> A whole team</label>' : ''}</div>
       <div id="shcWho"></div>
       <div class="form-grid mt-12"><div class="field"><label for="shcCat">Type</label><select id="shcCat" class="input">${Object.keys(CATS).map(k => `<option value="${k}">${esc(CATS[k])}</option>`).join('')}</select></div>
       <div class="field"><label for="shcDue">Reply by</label><input id="shcDue" class="input" type="datetime-local" value="${localDt(due)}"></div>
       <div class="field span-2"><label for="shcReason">Reason, in one line (everyone in MMS sees this)</label><input id="shcReason" class="input" maxlength="160" placeholder="December report not submitted"></div>
       <div class="field span-2"><label for="shcDet">Details (only the person and the people above them see this)</label><textarea id="shcDet" rows="5" maxlength="4000" placeholder="What happened, when, and what you want explained."></textarea></div></div>`,
      `<button type="button" class="btn primary" data-action="shc-send" id="shcSend">Send showcause</button>`, true);
    who();
  }
  const chosen = () => { const f = X.form; return f.aud === 'team' ? ((teams().find(t => t.k === f.team) || {}).list || []).map(e => e.enroll) : Object.keys(f.pick).filter(k => f.pick[k]); };
  function who() {
    const f = X.form, box = $('#shcWho'); if (!box) return;
    if (f.aud === 'team') box.innerHTML = `<div class="field"><label for="shcTeam">Team</label><select id="shcTeam" class="input">${teams().map(t => `<option value="${t.k}"${t.k === f.team ? ' selected' : ''}>${esc(t.label)} (${people(t.list.length)})</option>`).join('')}</select><small class="muted" id="shcTl"></small></div>`;
    else box.innerHTML = `<div class="field"><label for="shcFind">People</label><input id="shcFind" class="input" placeholder="Search a name or enroll ID" autocomplete="off"></div><div class="shc-pick" id="shcPick">${pool().map(e => `<label data-s="${esc((e.name + ' ' + e.enroll + ' ' + (e.designation || '')).toLowerCase())}"><input type="checkbox" value="${esc(e.enroll)}"${f.pick[e.enroll] ? ' checked' : ''}>${avatarHtml(e.enroll, e.name, 'sm')}<span>${esc(e.name)}<small>${esc(e.designation || '')}</small></span></label>`).join('')}</div>`;
    tally();
  }
  function tally() {
    const n = chosen().length, b = $('#shcSend'), t = $('#shcTl');
    if (b) { b.textContent = n ? 'Send showcause to ' + people(n) : 'Send showcause'; b.disabled = !n; }
    if (t) t.textContent = 'Each person gets their own showcause and must reply: ' + chosen().map(nm).join(', ') + '.';
  }
  const fail = m => { const e = $('#shcErr'); if (e) e.textContent = m; else toast(m, 'danger'); };
  async function run(el, name, args, done) {
    if (el.disabled) return;
    const call = a => cloud.sb.rpc(name, a).then(x => x, e => ({ error: e }));
    el.disabled = true; let r = await call(args);
    /* before supabase/showcause_marks.sql is run: the decision is saved, without the mark */
    if (r.error && args.p_score && /schema cache|could not find|does not exist/i.test(r.error.message || '')) { const a = Object.assign({}, args); delete a.p_score; r = await call(a); if (!r.error) done += ' The mark was not saved: the System Admin runs supabase/showcause_marks.sql first.'; }
    el.disabled = false;
    if (r.error) { fail(r.error.message || 'It could not be saved. Try again.'); return; }
    closeModal(); toast(done, 'success');
    if (X.busy) await X.busy;
    await load(); if (ui.view === 'showcause') { if (name === 'showcause_send') ui.tabs.showcause = 'sent'; renderView(); } renderOrdersBell();
  }

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="shc-"]') : null;
    if (!el) return;
    const a = el.dataset.action, id = el.dataset.id;
    if (a === 'shc-new') openNew(id);
    else if (a === 'shc-open') { closeModal(); goto('showcause/' + id); }
    else if (a === 'shc-gain-ok' || a === 'shc-gain-no') run(el, 'showcause_gain_decide', { p_case: +id, p_ok: a === 'shc-gain-ok' }, a === 'shc-gain-ok' ? 'Points given to Strategic Planning.' : 'Refused: no points given.');
    else if (a === 'shc-defend') openDefend(id);
    else if (a === 'shc-dec') openDecide(id);
    else if (a === 'shc-wd') { const c = caseOf(id); openWithdraw(c.showcause_id, c.id); }
    else if (a === 'shc-wdall') openWithdraw(+id);
    else if (a === 'shc-defend-send') { const t = $('#shcDef').value.trim(); if (t.length < 10) return fail('Write your defence: at least 10 characters.'); run(el, 'showcause_defend', { p_case: +id, p_defence: t }, 'Your defence was sent.'); }
    else if (a === 'shc-decide') { const ok = !!el.dataset.ok, t = $('#shcNote').value.trim(), mk = $('#shcModal input[name=shcMk]:checked'); if (!mk) return fail('Choose a mark from 1 to 5.'); if (!ok && t.length < 3) return fail('Write why you reject the defence.'); run(el, 'showcause_decide', { p_case: +id, p_approve: ok, p_note: t || null, p_score: +mk.value }, (ok ? 'Defence approved' : 'Defence rejected') + ', mark ' + mk.value + '/5.'); }
    else if (a === 'shc-withdraw') run(el, 'showcause_withdraw', { p_showcause: +id, p_case: +el.dataset.case || null }, 'Showcause withdrawn.');
    else if (a === 'shc-send') {
      const r = $('#shcReason').value.trim(), d = $('#shcDet').value.trim(), due = new Date($('#shcDue').value), f = X.form;
      if (r.length < 3) return fail('Write the reason in one line.');
      if (d.length < 3) return fail('Write the details.');
      if (isNaN(due) || due < Date.now() + 30 * 6e4) return fail('Choose a deadline at least 30 minutes from now.');
      const l = chosen(), tm = f.aud === 'team' ? (teams().find(t => t.k === f.team) || {}).label : null;
      run(el, 'showcause_send', { p_reason: r, p_category: $('#shcCat').value, p_details: d, p_due: due.toISOString(), p_enrolls: l, p_team: tm && f.team === 'mine' ? 'Team of ' + cloud.me.name.slice(0, 70) : tm }, 'Showcause sent to ' + people(l.length) + '.');
    }
  });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'shcFind') { const q = t.value.trim().toLowerCase(); $$('#shcPick label').forEach(l => { l.hidden = !!q && l.dataset.s.indexOf(q) === -1; }); }
    else if (t.closest && t.closest('#shcPick')) { X.form.pick[t.value] = t.checked; tally(); }
  });
  document.addEventListener('change', e => {
    if (e.target.name === 'shcMk') { const er = $('#shcErr'); if (er) er.textContent = ''; }
    else if (e.target.name === 'shcAud') { X.form.aud = e.target.value; who(); }
    else if (e.target.id === 'shcTeam') { X.form.team = e.target.value; tally(); }
  });

  const css = document.createElement('style');
  css.textContent = `.callout.danger{border-color:var(--danger);background:var(--danger-soft)}.callout.danger .icon{color:var(--danger)}.shc-ic{flex:none;display:block}.shc-h{display:flex;gap:12px;align-items:flex-start}.shc-h>div{min-width:0;flex:1}.shc-card{padding:16px 18px;margin:0 0 14px}.shc-card.bad{border-color:var(--danger)}
.shc-t{font-weight:600}.shc-t .pf-n{font-weight:600}.shc-r{font-size:var(--fs-lg);font-weight:600;overflow-wrap:anywhere}.shc-m{display:flex;flex-wrap:wrap;gap:6px;align-items:center;color:var(--text-3);font-size:var(--fs-sm);margin-top:4px}
.shc-det,.shc-q p{white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0 0}.shc-q{background:var(--neutral-soft);border-radius:10px;padding:10px 14px;margin-top:10px}.shc-q p{margin-top:4px}.shc-q.approved{background:var(--success-soft)}.shc-q.rejected{background:var(--danger-soft)}
.shc-b{display:flex;gap:8px;flex-wrap:wrap}.shc-card>.shc-b:not(:empty),.shc-p>.shc-b:not(:empty){margin-top:12px}.shc-p{border-top:1px solid var(--border);padding:12px 0 2px;margin-top:12px}.shc-ph{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center}
.shc-n{display:flex;gap:12px;align-items:center;padding:12px 14px;border-bottom:1px solid var(--border)}.shc-n:last-child{border-bottom:0}.shc-n.new{background:var(--danger-soft)}.shc-n>div:nth-of-type(1){flex:1;min-width:0;display:flex;flex-direction:column;overflow-wrap:anywhere}.shc-n small{color:var(--text-3)}.shc-list{padding:0;overflow:hidden}.shc-nn{align-items:flex-start}.shc-nn>div>b{font-size:var(--fs-lg)}.shc-to{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0}.shc-to>span{color:var(--text-2);margin-right:2px}.shc-to i{font-style:normal;background:var(--surface);border:1px solid var(--border);border-radius:999px;padding:2px 10px 2px 3px;max-width:100%}.shc-to i.me{border-color:var(--danger)}
#shcStrip{display:flex;align-items:center;gap:12px;padding:10px 22px;background:#b3261c;color:#fff}.shc-strip-t{flex:1;min-width:0;display:flex;flex-direction:column}.shc-strip-t span{font-size:var(--fs-sm)}#shcStrip .shc-def{background:#fff;color:#a01d14;border-color:#fff;font-weight:600;flex:none}
.shc-seg{display:flex;gap:18px;margin-bottom:12px}.shc-seg label{display:flex;gap:6px;align-items:center}.shc-pick{max-height:190px;overflow:auto;border:1px solid var(--border);border-radius:10px;margin-top:8px}.shc-pick label{display:flex;gap:10px;align-items:center;padding:7px 12px;cursor:pointer}.shc-pick label[hidden]{display:none}.shc-pick label:hover{background:var(--neutral-soft)}.shc-pick span{display:flex;flex-direction:column;min-width:0}.shc-pick .org-av{flex:none;display:inline-flex}.shc-pick small{color:var(--text-3)}
.shc-mk{border:0;padding:0;margin:16px 0 0;display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.shc-mk legend{font-weight:600;margin-bottom:8px}.shc-mk label{cursor:pointer;position:relative}.shc-mk input{position:absolute;opacity:0}.shc-mk span{display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px 4px;border:1px solid var(--border-strong);border-radius:10px;font-size:var(--fs-sm);text-align:center}.shc-mk b{font-size:20px}.shc-mk label:hover span{background:var(--neutral-soft)}.shc-mk input:checked+span{border-color:var(--primary);background:var(--primary-soft);color:var(--primary);box-shadow:inset 0 0 0 1px var(--primary)}.shc-mk input:focus-visible+span{outline:2px solid var(--primary);outline-offset:2px}.shc-err{color:var(--danger);margin:10px 0 0;font-weight:600}.shc-err:empty{display:none}.shc-pf{margin-top:4px}.shc-note{margin-bottom:14px}
@media(max-width:600px){#shcStrip{padding:10px 14px}.shc-n{flex-wrap:wrap}.shc-h{flex-wrap:wrap}.shc-h>div{flex:1 1 200px}}`;
  document.head.appendChild(css);

  VIEWS.showcause = { title: 'Showcause', render };
  const home = NAV[0];
  if (!home.items.some(i => i.view === 'showcause')) home.items.splice(home.items.findIndex(i => i.view === 'calendar') + 2, 0, { view: 'showcause', label: 'Showcause', icon: 'showcause' });

  Object.assign(X, { mayaMenu, openDecide, canSendAny: canSend, load, ready, count, marks, tabHtml, profileHtml, openDefend, openNew, mark, canSend: en => canSend() && pool().some(e => e.enroll === en), strip });
})();
