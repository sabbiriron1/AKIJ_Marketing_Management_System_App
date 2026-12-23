/* =========================================================================
   Evidence requests — loaded after the main app script, before maya.js.
   Strategic Planning, the CBDO and the System Admin can ask a person to add
   evidence to an activity they marked done without it (a revision request
   for evidence). Requests live in public.evidence_requests
   (supabase/evidence.sql). The person asked sees them in the bell
   (Notifications → Evidence) with "Add evidence", which opens the activity;
   the request closes by itself as soon as evidence is saved on it, and the
   person who asked is told. MAYA sends requests through window.EVID.
   ========================================================================= */
(function () {
  'use strict';
  if (window.EVID) return;
  const EVID = window.EVID = { list: [], loaded: false, missing: false };

  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !isGuest() && cloud.me;
  const meEnroll = () => (on() ? cloud.me.enroll : '');
  const ownCal = () => on() && cloud.viewing === cloud.me.name;
  /* Strategic Planning, the Office of the CBDO and the System Admin — the database checks the same */
  function canAsk() { return !!on() && (cloud.me.function_key === 'sp' || cloud.me.function_key === 'cbdo' || cloud.me.role === 'admin'); }
  const hasEv = c => !!(c && String(c.evidence || '').trim());

  /* ---------- loading and notifications (called from ordersLoad) ---------- */
  async function load(notify) {
    if (!on()) return;
    const me = meEnroll();
    let r;
    try { r = await cloud.sb.from('evidence_requests').select('*').or('to_enroll.eq.' + me + ',from_enroll.eq.' + me).order('created_at', { ascending: false }).limit(500); }
    catch (e) { return; }
    if (r.error) { if (/evidence_requests|does not exist|schema cache/i.test(r.error.message || '')) EVID.missing = true; return; }
    EVID.missing = false;
    const before = {}; EVID.list.forEach(x => { before[x.id] = x.status; });
    EVID.list = r.data || [];
    if (notify && EVID.loaded) {
      const msgs = [];
      const fresh = EVID.list.filter(x => x.to_enroll === me && x.status === 'open' && !before[x.id]);
      if (fresh.length) msgs.push(fresh.length > 1 ? fresh.length + ' requests to add evidence' : nameOfEnroll(fresh[0].from_enroll) + ' asked for evidence: ' + fresh[0].activity);
      const answered = EVID.list.filter(x => x.from_enroll === me && x.status === 'done' && before[x.id] === 'open');
      if (answered.length) msgs.push(answered.length > 1 ? answered.length + ' evidence requests answered' : nameOfEnroll(answered[0].to_enroll) + ' added evidence: ' + answered[0].activity);
      if (msgs.length) { toast(msgs.join(' · ') + ' — open the bell to see.', 'info'); if (typeof desktopNotify === 'function') desktopNotify(msgs); }
    }
    EVID.loaded = true;
    resolveOwn();
    if (typeof renderOrdersBell === 'function') renderOrdersBell();
  }
  /* requests waiting for me */
  function pending() { const me = meEnroll(); return EVID.list.filter(x => x.to_enroll === me && x.status === 'open'); }
  /* requests I sent */
  function sent() { const me = meEnroll(); return EVID.list.filter(x => x.from_enroll === me); }
  function openFor(enroll, calId, ds) { return EVID.list.find(x => x.to_enroll === enroll && x.cal_id === calId && (x.occ_date || '') === (ds || '') && x.status === 'open') || null; }
  window.evidLoad = load;
  window.evidCount = () => (on() ? pending().length : 0);

  /* close my open requests once the activity has evidence (checked after edits and every few seconds) */
  let resolving = false;
  async function resolveOwn() {
    if (resolving || !ownCal() || EVID.missing) return;
    const todo = pending().map(x => ({ x, c: (state.calendar || []).find(c => c.id === x.cal_id) })).filter(o => hasEv(o.c));
    if (!todo.length) return;
    resolving = true;
    try {
      let n = 0;
      for (const o of todo) {
        const r = await cloud.sb.rpc('evidence_request_done', { p_id: o.x.id, p_evidence: String(o.c.evidence).trim() });
        if (!r.error && r.data) { o.x.status = 'done'; o.x.evidence = String(o.c.evidence).trim(); n++; }
      }
      if (n) {
        toast(n > 1 ? 'Thanks — ' + n + ' evidence requests answered.' : 'Thanks — evidence sent to ' + nameOfEnroll(todo[0].x.from_enroll) + '.', 'success');
        if (typeof renderOrdersBell === 'function') renderOrdersBell();
        if (document.getElementById('ordersModal') && typeof renderOrdersModal === 'function') renderOrdersModal();
      }
    } finally { resolving = false; }
  }
  setInterval(() => { if (pending().length) resolveOwn(); }, 15000);
  /* a closing form is the usual moment evidence was just saved */
  const watchModal = () => { const m = document.getElementById('modalRoot'); if (!m) return; new MutationObserver(() => { if (!m.querySelector('.modal-overlay') && pending().length) setTimeout(resolveOwn, 600); }).observe(m, { childList: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchModal); else watchModal();

  /* ---------- asking ---------- */
  /* items: [{ enroll, calId, date, activity }] — returns { ok, sent, skipped, error } */
  async function ask(items, note) {
    if (!canAsk()) return { ok: false, error: 'Only Strategic Planning, the CBDO and the System Admin can ask for evidence.' };
    if (EVID.missing) return { ok: false, error: 'Evidence requests are not switched on yet: the System Admin needs to run supabase/evidence.sql.' };
    const me = meEnroll(), seen = {};
    const rows = [];
    let skipped = 0;
    (items || []).forEach(it => {
      const k = it.enroll + '|' + it.calId + '|' + (it.date || '');
      if (!it.enroll || !it.calId || it.enroll === me || seen[k] || openFor(it.enroll, it.calId, it.date)) { skipped++; return; }
      seen[k] = true;
      rows.push({ from_enroll: me, to_enroll: it.enroll, cal_id: it.calId, occ_date: it.date || null, activity: String(it.activity || 'Activity').slice(0, 300), note: note ? String(note).slice(0, 1000) : null });
    });
    if (!rows.length) return { ok: true, sent: 0, skipped };
    let r;
    try { r = await cloud.sb.from('evidence_requests').insert(rows).select('id'); } catch (e) { r = { error: e }; }
    if (r.error) return { ok: false, error: r.error.message || String(r.error) };
    await load(false);
    return { ok: true, sent: rows.length, skipped };
  }
  async function cancel(id) {
    const r = await cloud.sb.rpc('evidence_request_cancel', { p_id: id });
    if (r.error) { toast('Could not withdraw it: ' + (r.error.message || r.error), 'danger'); return false; }
    toast('Request withdrawn.', 'success');
    await load(false);
    if (document.getElementById('ordersModal') && typeof renderOrdersModal === 'function') renderOrdersModal();
    return true;
  }

  /* ---------- the Evidence tab of the notifications window ---------- */
  const when = x => x.occ_date ? fmtDate(x.occ_date) : '';
  function rowHtml(x, mine) {
    const st = x.status === 'open' ? badge(mine ? 'Waiting' : 'To do', 'warning') : x.status === 'done' ? badge('Evidence added', 'success') : badge('Withdrawn', 'neutral');
    const who = mine ? 'To ' + nameOfEnroll(x.to_enroll) : 'From ' + nameOfEnroll(x.from_enroll);
    const act = !mine && x.status === 'open' ? `<button type="button" class="btn sm primary" data-action="open-activity" data-cal="${esc(x.cal_id)}" data-date="${esc(x.occ_date || '')}">Add evidence</button>`
      : mine && x.status === 'open' ? `<button type="button" class="btn sm" data-action="evid-cancel" data-id="${esc(x.id)}">Withdraw</button>` : '';
    return `<tr><td><div class="cell-title">${esc(x.activity)}</div><div class="cell-sub">${esc(who)}${when(x) ? ' · done ' + esc(when(x)) : ''}</div>
      ${x.note ? `<div class="cell-sub">“${esc(x.note)}”</div>` : ''}${x.status === 'done' && x.evidence ? `<div class="cell-sub ev-cell">📎 ${linkify(x.evidence)}</div>` : ''}</td>
      <td class="nowrap">${esc(fmtDate(String(x.created_at).slice(0, 10)))}</td><td>${st}</td><td class="right nowrap">${act}</td></tr>`;
  }
  const table = (list, mine) => `<table class="data-table"><thead><tr><th scope="col">Activity</th><th scope="col">Asked</th><th scope="col">Status</th><th scope="col" class="right"></th></tr></thead><tbody>${list.map(x => rowHtml(x, mine)).join('')}</tbody></table>`;
  window.evidTabHtml = function () {
    if (EVID.missing) return { tools: '', body: emptyState('check', 'Evidence requests are not switched on yet', 'The System Admin needs to run supabase/evidence.sql in Supabase.') };
    const me = meEnroll();
    const forMe = EVID.list.filter(x => x.to_enroll === me && (x.status === 'open' || Date.now() - new Date(x.done_at || x.created_at).getTime() < 14 * 864e5));
    const byMe = canAsk() ? sent().slice(0, 40) : [];
    let body = forMe.length ? `<p class="muted small">Open the activity, add a link or a short note as evidence and save — the request closes by itself.</p>${table(forMe, false)}`
      : emptyState('check', 'No evidence requests for you', 'When Strategic Planning or the CBDO asks you to add evidence to done work, it appears here.');
    if (byMe.length) body += `<h4 class="mt-16">Asked by me</h4>${table(byMe, true)}`;
    return { tools: '', body };
  };

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action="evid-cancel"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    cancel(el.dataset.id);
  }, true);

  Object.assign(EVID, { load, pending, sent, openFor, ask, cancel, canAsk, resolveOwn, signedIn: () => !!on() });
})();
