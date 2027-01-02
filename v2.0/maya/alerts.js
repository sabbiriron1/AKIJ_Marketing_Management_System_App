/* =========================================================================
   MAYA alerts — loaded after evidence.js and maya/files.js, before maya.js.
   MAYA works out the signed-in person's own alerts in their browser when the
   MMS opens (morning brief, report and KPI deadlines, weekly team note,
   figure alerts) and keeps them in public.maya_alerts (supabase/maya_alerts.sql):
   one row per person per alert key, so each appears once on any device.
   They show in the bell (Notifications → MAYA). Muted types live in
   public.maya_alert_mutes. Without the SQL, alerts stay in this browser.
   ========================================================================= */
(function () {
  'use strict';
  if (window.MAYAALERTS) return;
  const KINDS = ['brief', 'score', 'deadline', 'kpi', 'team', 'figures', 'learn', 'answered'];
  const KEEP_DAYS = 30, LS = 'maya.alerts.v1';
  const A = window.MAYAALERTS = { KINDS, items: [], mutes: [], local: false, loadedFor: '', loading: null };

  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !isGuest() && !!cloud.me && !!cloud.sb;
  const me = () => (on() ? cloud.me.enroll : '');
  const lang = () => (window.MAYA && MAYA.lang ? MAYA.lang() : 'en');
  const pick = v => (v && typeof v === 'object' ? (lang() === 'bn' && v.bn ? v.bn : v.en || v.bn || '') : String(v || ''));
  const sinceIso = () => new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
  /* only "the table isn't there" switches to this-browser mode — not permission, duplicate or network errors */
  const noTable = err => !!err && (err.code === '42P01' || err.code === 'PGRST205' || /could not find the table|relation "?[\w.]*maya_alert\w*"? does not exist/i.test(err.message || ''));
  const escA = s => (typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  /* ---------- this browser's copy, used only when the tables don't exist ---------- */
  function lsAll() { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } }
  function lsSave() {
    if (!A.local || !me()) return;
    const all = lsAll(); all[me()] = { items: A.items, mutes: A.mutes };
    try { localStorage.setItem(LS, JSON.stringify(all)); } catch (e) { /* storage full: alerts live for this visit */ }
  }
  function lsLoad() { const m = lsAll()[me()] || {}; A.items = (m.items || []).filter(a => a.created_at >= sinceIso()); A.mutes = m.mutes || []; }

  /* ---------- loading ---------- */
  async function reload() {
    if (!on()) { A.items = []; A.mutes = []; A.loadedFor = ''; return; }
    const who = me();
    let a, m;
    try {
      [a, m] = await Promise.all([
        cloud.sb.from('maya_alerts').select('*').eq('to_enroll', who).gte('created_at', sinceIso()).order('created_at', { ascending: false }).limit(300),
        cloud.sb.from('maya_alert_mutes').select('*').eq('enroll', who)]);
    } catch (e) { return; }
    if (me() !== who) return;
    if (noTable(a.error) || noTable(m.error)) { A.local = true; lsLoad(); }
    else if (!a.error && !m.error) { A.local = false; A.items = a.data || []; A.mutes = (m.data || []).map(x => x.kind); }
    else return;   /* a failed load is not "loaded": try again on the next bell refresh */
    A.loadedFor = who;
    sortItems();
    if (typeof renderOrdersBell === 'function') renderOrdersBell();
  }
  /* called with the bell's own loading (every 20 s): load once per person */
  async function load() {
    if (!on()) return;
    if (A.loadedFor !== me()) { if (!A.loading) A.loading = reload().finally(() => { A.loading = null; }); await A.loading; }
    if (typeof A.afterLoad === 'function') { try { await A.afterLoad(); } catch (e) { /* rules are optional */ } }
  }
  function sortItems() { A.items.sort((x, y) => String(y.created_at).localeCompare(String(x.created_at))); }

  /* ---------- reading and writing ---------- */
  const list = () => A.items.filter(a => a.created_at >= sinceIso());
  const unseen = () => list().filter(a => !a.seen_at);
  const muted = kind => A.mutes.indexOf(kind) !== -1;

  async function add(a) {
    if (!on() || !a || !a.key || KINDS.indexOf(a.kind) === -1 || muted(a.kind)) return false;
    if (A.loadedFor !== me()) await reload();
    if (A.loadedFor !== me() || A.items.some(x => x.key === a.key)) return false;
    const row = { to_enroll: me(), key: String(a.key).slice(0, 120), kind: a.kind, title: a.title, body: a.body || null, action: a.action || null };
    if (A.local) {
      A.items.push(Object.assign({ id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), created_at: new Date().toISOString(), seen_at: null }, row));
      sortItems(); lsSave(); bell(); return true;
    }
    let r;
    try { r = await cloud.sb.from('maya_alerts').upsert([row], { onConflict: 'to_enroll,key', ignoreDuplicates: true }).select(); } catch (e) { return false; }
    if (noTable(r.error)) { A.local = true; lsLoad(); return add(a); }
    if (r.error || !(r.data || []).length) {
      /* made on another device or tab meanwhile: pick it up */
      if (!r.error) await reload();
      return false;
    }
    if (!A.items.some(x => x.key === a.key)) A.items.push(r.data[0]);
    sortItems(); bell();
    return true;
  }
  function markSeen() {
    const ids = unseen().map(a => a.id);
    if (!ids.length) return;
    const at = new Date().toISOString();
    A.items.forEach(a => { if (ids.indexOf(a.id) !== -1) a.seen_at = at; });
    if (A.local) lsSave();
    else cloud.sb.from('maya_alerts').update({ seen_at: at }).in('id', ids).then(() => {}, () => {});
    bell();
  }
  /* always written, whatever this page thinks: another device may have changed it */
  async function mute(kind, yes) {
    if (!on() || KINDS.indexOf(kind) === -1) return false;
    if (A.loadedFor !== me()) await reload();
    const set = () => { A.mutes = A.mutes.filter(k => k !== kind); if (yes) A.mutes.push(kind); };
    if (A.local) { set(); lsSave(); return true; }
    let r;
    try {
      r = yes ? await cloud.sb.from('maya_alert_mutes').insert([{ enroll: me(), kind }])
        : await cloud.sb.from('maya_alert_mutes').delete().eq('enroll', me()).eq('kind', kind);
    } catch (e) { return false; }
    if (noTable(r.error)) { A.local = true; set(); lsSave(); return true; }
    if (r.error && r.error.code !== '23505') return false;   /* 23505: already muted elsewhere */
    set();
    return true;
  }
  /* mutes may have changed on another device: read them before each run */
  async function refreshMutes() {
    if (A.local) return true;
    let m;
    try { m = await cloud.sb.from('maya_alert_mutes').select('*').eq('enroll', me()); } catch (e) { return false; }
    if (noTable(m.error)) { A.local = true; lsLoad(); return true; }
    if (m.error) return false;
    A.mutes = (m.data || []).map(x => x.kind);
    return true;
  }
  function bell() { if (typeof renderOrdersBell === 'function') renderOrdersBell(); }

  /* ---------- the bell's MAYA tab ---------- */
  window.mayaAlertLoad = load;
  window.mayaAlertCount = () => (on() ? unseen().length : 0);
  const ICON = { brief: '☀️', score: '🏆', deadline: '📅', kpi: '🎯', team: '👥', figures: '📈', learn: '📝', answered: '💬' };
  const BTN = { en: 'Open', bn: 'খুলুন' };
  function when(a) { try { const d = new Date(a.created_at); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  window.mayaAlertTabHtml = function () {
    const items = list().slice().sort((x, y) => (!x.seen_at === !y.seen_at ? 0 : x.seen_at ? 1 : -1));
    let body = '';
    if (A.local) body += `<p class="muted small">${lang() === 'bn' ? 'এই অ্যালার্টগুলো শুধু এই ব্রাউজারে আছে। সব ডিভাইসে পেতে System Admin-কে Supabase-এ <code>supabase/maya_alerts.sql</code> চালাতে হবে।' : 'These alerts are kept in this browser only. To have them on every device, the System Admin needs to run <code>supabase/maya_alerts.sql</code> in Supabase.'}</p>`;
    if (!items.length) {
      body += typeof emptyState === 'function'
        ? emptyState('check', lang() === 'bn' ? 'MAYA-র কোনো অ্যালার্ট নেই' : 'No alerts from MAYA', lang() === 'bn' ? 'সকালের ব্রিফ, রিপোর্টের শেষ তারিখ, টিমের সাপ্তাহিক নোট আর বড় পরিবর্তন এখানে আসবে।' : 'Your morning brief, report deadlines, the weekly team note and big changes in the figures appear here.')
        : '<p>No alerts from MAYA.</p>';
    } else {
      body += `<div class="maya-alerts">${items.map(a => `<div class="maya-alert${a.seen_at ? '' : ' new'}" data-alert="${escA(a.id)}">
        <div class="maya-alert-h"><span class="maya-alert-i">${ICON[a.kind] || '🔔'}</span> <b>${escA(pick(a.title))}</b>${a.seen_at ? '' : ' <span class="badge info">New</span>'}<span class="muted small maya-alert-t">${escA(when(a))}</span></div>
        ${a.body ? `<div class="cell-sub">${pick(a.body)}</div>` : ''}
        ${a.action ? `<div class="mt-8"><button type="button" class="btn sm" data-action="maya-alert-go" data-id="${escA(a.id)}">${escA(pick(a.action.label) || BTN[lang()] || BTN.en)}</button></div>` : ''}
      </div>`).join('')}</div>`;
      setTimeout(markSeen, 0);
    }
    body += `<p class="muted small mt-16">${lang() === 'bn' ? 'কোনো ধরনের অ্যালার্ট বন্ধ করতে MAYA-কে বলুন, যেমন “সকালের ব্রিফ বন্ধ করো”।' : 'To stop a kind of alert, tell MAYA, for example “stop the morning brief”.'}</p>`;
    return { tools: '', body };
  };
  function runAction(a) {
    const x = a && a.action;
    if (!x) return;
    const close = () => { const root = document.querySelector('#modalRoot'); if (root) root.innerHTML = ''; document.body.classList.remove('modal-open'); };
    close();
    if (x.maya && window.MAYA) {   /* fresh taught answers and policies first: the follow-up's answer may be minutes old */
      Promise.resolve(MAYA.refreshLearning ? MAYA.refreshLearning().catch(() => null) : null).then(() => MAYA.ask(x.maya));
      return;
    }
    if (x.cal && typeof goto === 'function') {
      const d = typeof parseLocalDate === 'function' ? parseLocalDate(x.cal) : null;
      if (d && typeof ui !== 'undefined') ui.calMonth = { year: d.getFullYear(), month: d.getMonth() };
      if (typeof ui !== 'undefined' && ui.view === 'calendar' && typeof renderView === 'function') renderView(); else goto('calendar');
      return;
    }
    if (x.go && typeof goto === 'function') goto(x.go);
  }
  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action="maya-alert-go"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    runAction(A.items.find(a => a.id === el.dataset.id));
  }, true);

  const css = document.createElement('style');
  css.textContent = `.maya-alerts{display:flex;flex-direction:column;gap:10px}.maya-alert{border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:10px 12px}
.maya-alert.new{border-color:var(--primary,#2563eb);background:var(--primary-soft,rgba(37,99,235,.05))}.maya-alert-h{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.maya-alert-t{margin-left:auto}.maya-alert .mt-8{margin-top:8px}`;
  document.head.appendChild(css);

  /* =====================================================================
     The rules. Each takes { today: 'YYYY-MM-DD', me } and returns an alert
     ({ key, kind, title:{en,bn}, body:{en,bn}, action }) or null.
     ===================================================================== */
  const BN_D = '০১২৩৪৫৬৭৮৯';
  const bnN = n => String(n).replace(/\d/g, d => BN_D[d]);
  const MON_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MON_BN = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  const ymAdd = (ym, n) => { const t = +ym.slice(0, 4) * 12 + (+ym.slice(5, 7) - 1) + n; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); };
  const monEn = ym => MON_EN[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
  const monBn = ym => MON_BN[+ym.slice(5, 7) - 1] + ' ' + bnN(ym.slice(0, 4));
  const dayEn = ds => +ds.slice(8, 10) + ' ' + monEn(ds.slice(0, 7));
  const dayBn = ds => bnN(+ds.slice(8, 10)) + ' ' + monBn(ds.slice(0, 7));
  const lastDay = ym => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0); return ym + '-' + String(d.getDate()).padStart(2, '0'); };
  const addDaysIso = (ds, n) => { const d = new Date(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8, 10) + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const plEn = (n, w, ws) => n + ' ' + (n === 1 ? w : (ws || w + 's'));
  const firstName = m => String((m && m.name) || '').replace(/^(md\.?|mohammad|mohammed|muhammad)\s+/i, '').split(/\s+/)[0] || '';

  async function ruleBrief(ctx) {
    const ds = ctx.today, m = ctx.me;
    if (!window.MAYA || !MAYA._brief) return null;
    if (cloud.viewing && m && cloud.viewing !== m.name) return null;   /* someone else's calendar is on screen */
    const b = MAYA._brief(ds);
    if (!b || !b.working) return null;
    const fn = firstName(m);
    const en = [], bn = [];
    if (b.overdue) { en.push(plEn(b.overdue, 'overdue item')); bn.push(bnN(b.overdue) + 'টি কাজ আগের দিনের, এখনো শেষ হয়নি'); }
    if (b.meetings) { en.push(plEn(b.meetings, 'meeting') + ' today'); bn.push('আজ ' + bnN(b.meetings) + 'টি মিটিং'); }
    if (b.noEvidence) { en.push(plEn(b.noEvidence, 'done task') + ' without evidence'); bn.push(bnN(b.noEvidence) + 'টি শেষ কাজে evidence নেই'); }
    return {
      key: 'brief:' + ds, kind: 'brief',
      title: { en: `Good morning${fn ? ', ' + fn : ''}! ` + (b.open ? plEn(b.open, 'task') + ' open today' : 'Nothing open on your calendar today'),
               bn: `শুভ সকাল${fn ? ', ' + fn : ''}! ` + (b.open ? 'আজ ' + bnN(b.open) + 'টি কাজ বাকি' : 'আজ ক্যালেন্ডারে কোনো কাজ বাকি নেই') },
      body: { en: en.length ? en.join(' · ') : 'Nothing overdue. 🎉', bn: bn.length ? bn.join(' · ') : 'কোনো কাজ পিছিয়ে নেই। 🎉' },
      action: { cal: ds, label: { en: 'Open today', bn: 'আজকের কাজ' } }
    };
  }

  /* "SKU (Brand)" for the SKUs of a brand */
  async function unitNames() {
    const r = await cloud.sb.from('mlr_sbus').select('*'), all = (r && !r.error && r.data) || [], by = {};
    all.forEach(x => { by[x.sbu] = x; });
    return x => { const u = by[x.sbu]; return u && u.parent ? (u.label || u.sbu) + ' (' + ((by[u.parent] || {}).label || u.parent) + ')' : x.label || x.sbu; };
  }
  /* Monthly Leadership Report: Brand reports the brands and SKUs it covers, PR reports every brand; a month opens on the 27th, due the 28th */
  const GATE_OF_FN = { brand: 'offline', pr: 'pr' };
  /* the open month first, then earlier months the System Admin still keeps open (deadlines.js) */
  async function eachOpen(kind, open, make) {
    if (window.MMSDUE) await window.MMSDUE.load();
    const more = window.MMSDUE ? window.MMSDUE.months(kind).filter(x => x < open) : [];
    for (const month of more.concat(open)) { const a = await make(month); if (a) return a; }
    return null;
  }
  const ruleMlr = ctx => eachOpen('mlr', +ctx.today.slice(8, 10) >= 27 ? ctx.today.slice(0, 7) : ymAdd(ctx.today.slice(0, 7), -1), month => mlrAlert(ctx, month));
  async function mlrAlert(ctx, month) {
    const ds = ctx.today, m = ctx.me;
    const gate = m && GATE_OF_FN[m.function_key];
    if (!gate) return null;
    const mdate = month + '-01';
    if (mdate < '2026-11-01') return null;   /* reporting began with November 2026 */
    const due = window.MMSDUE ? window.MMSDUE.due('mlr', month) : month + '-28';
    const step = ds > due ? 3 : ds === due ? 2 : ds === addDaysIso(due, -1) ? 1 : 0;   /* the day before · the day · after: late — once each */
    if (!step) return null;   /* extended: no reminder until the day before */
    const st = await cloud.sb.rpc('mlr_status', { p_month: mdate });
    if (st.error) return null;
    const left = (st.data || []).filter(x => x.gate === gate && x.covered_by_me && x.status === 'missing');
    if (!left.length) return null;
    const nameOf = await unitNames(), names = left.map(x => escA(nameOf(x))).join(', ');
    const moved = due > month + '-28' ? ':' + due : '';   /* an extended deadline gets its own reminders */
    return {
      key: 'mlr:' + mdate + ':' + step + moved, kind: 'deadline',
      title: step === 3
        ? { en: `${MON_EN[+month.slice(5, 7) - 1]}'s Monthly Leadership Report was due ${dayEn(due)} — it's late`, bn: `${MON_BN[+month.slice(5, 7) - 1]} মাসের Monthly Leadership Report জমার শেষ তারিখ ছিল ${dayBn(due)} — দেরি হয়ে গেছে` }
        : step === 2
        ? { en: `${MON_EN[+month.slice(5, 7) - 1]}'s Monthly Leadership Report is due today`, bn: `${MON_BN[+month.slice(5, 7) - 1]} মাসের Monthly Leadership Report আজই জমা দেওয়ার শেষ দিন` }
        : { en: `${MON_EN[+month.slice(5, 7) - 1]}'s Monthly Leadership Report is due tomorrow, ${dayEn(due)}`, bn: `${MON_BN[+month.slice(5, 7) - 1]} মাসের Monthly Leadership Report জমার শেষ তারিখ আগামীকাল, ${dayBn(due)}` },
      body: { en: 'Not sent yet: ' + names, bn: 'এখনো পাঠানো হয়নি: ' + names },
      action: { go: 'mlr', label: { en: 'Open the report', bn: 'রিপোর্ট খুলুন' } }
    };
  }

  /* KPI reports: a month's window opens on the set day and closes the day before that day next month */
  async function kpiCfg() {
    const k = window.KPIM && KPIM.cfg;
    if (k && k.loaded) return k;
    const r = await cloud.sb.from('kpi_settings').select('*').eq('id', 1).limit(1);
    const row = !r.error && r.data && r.data[0];
    return { hasDay: !!row && 'report_open_day' in row && !!+row.report_open_day, openDay: row ? +row.report_open_day || 1 : 1, firstMonth: row && row.first_month ? String(row.first_month).slice(0, 7) : '' };
  }
  async function ruleKpi(ctx) {
    const ds = ctx.today, m = ctx.me;
    if (!m) return null;
    const cfg = await kpiCfg(), cur = ds.slice(0, 7);
    return eachOpen('kpi', !cfg.hasDay || +ds.slice(8, 10) >= cfg.openDay ? cur : ymAdd(cur, -1), month => kpiAlert(ctx, cfg, month));
  }
  async function kpiAlert(ctx, cfg, month) {
    const ds = ctx.today, m = ctx.me;
    if (cfg.firstMonth && month < cfg.firstMonth) return null;
    const close = window.MMSDUE && window.MMSDUE.until('kpi', month) ? window.MMSDUE.due('kpi', month) : cfg.hasDay ? addDaysIso(ymAdd(month, 1) + '-' + String(cfg.openDay).padStart(2, '0'), -1) : lastDay(month);
    const which = ds === close ? 'last' : ds >= addDaysIso(close, -3) && ds < close ? '3' : '';
    if (!which) return null;
    const [d, a] = await Promise.all([cloud.sb.from('kpi_defs').select('*').eq('enroll', m.enroll).eq('active', true).limit(500),
      cloud.sb.from('kpi_approvals').select('*').eq('enroll', m.enroll).eq('month', month + '-01').limit(500)]);
    if (d.error || a.error) return null;
    const codes = (d.data || []).filter(x => !x.frequency || /^monthly$/i.test(x.frequency)).map(x => x.code || x.id);
    const sent = (a.data || []).filter(x => x.status !== 'revision').map(x => x.kpi_code);
    if (!codes.length || codes.every(c => sent.indexOf(c) !== -1)) return null;
    return {
      key: 'kpi:' + month + ':' + which, kind: 'kpi',
      title: which === 'last'
        ? { en: `Today is the last day to report your KPIs for ${monEn(month)}`, bn: `${monBn(month)} মাসের KPI রিপোর্ট পাঠানোর আজই শেষ দিন` }
        : { en: `Report your KPIs for ${monEn(month)} by ${dayEn(close)} — 3 days left`, bn: `${monBn(month)} মাসের KPI রিপোর্ট ${dayBn(close)}-এর মধ্যে পাঠান — আর ৩ দিন` },
      body: { en: `Reporting for ${monEn(month)} closes on ${dayEn(close)}.`, bn: `${monBn(month)} মাসের রিপোর্টিং বন্ধ হবে ${dayBn(close)}।` },
      action: { go: 'kpi', label: { en: 'Open My KPIs', bn: 'My KPIs খুলুন' } }
    };
  }
  /* Weekly team note: for anyone named as Supervisor in Users & Roles, about Sunday–Saturday of last week */
  const normN = v => (typeof normName === 'function' ? normName(v) : String(v || '').toLowerCase().replace(/\s+/g, ' ').trim());
  const working = ds => (typeof isWorkingDay === 'function' && typeof parseLocalDate === 'function' ? isWorkingDay(parseLocalDate(ds)) : [5, 6].indexOf(new Date(ds + 'T00:00').getDay()) === -1);
  async function ruleTeam(ctx) {
    const m = ctx.me;
    if (!m || !normN(m.name)) return null;
    const team = (cloud.roster || []).filter(e => e && e.active !== false && e.enroll !== m.enroll && String(e.enroll).indexOf('guest:') !== 0 && normN(e.supervisor) === normN(m.name));
    if (!team.length) return null;
    const dow = new Date(ctx.today + 'T00:00').getDay();
    const from = addDaysIso(ctx.today, -dow - 7), to = addDaysIso(from, 6);
    const ids = team.map(e => e.enroll);
    const [cs, ls] = await Promise.all([cloud.sb.from('employee_state').select('enroll,data').in('enroll', ids),
      cloud.sb.from('leave_requests').select('enroll,from_date,to_date,status').eq('status', 'approved').lte('from_date', to).gte('to_date', from)]);
    if (cs.error) return null;
    const calOf = {}; (cs.data || []).forEach(x => { calOf[x.enroll] = (x.data && x.data.calendar) || []; });
    const leave = (!ls.error && ls.data) || [];
    const onLeave = (en, ds) => leave.some(l => l.enroll === en && l.from_date <= ds && l.to_date >= ds);
    const days = []; for (let i = 0; i < 7; i++) days.push(addDaysIso(from, i));
    let tDone = 0, tLate = 0;
    const en = [], bn = [];
    team.sort((a, b) => String(a.name).localeCompare(String(b.name))).forEach(e => {
      const nm = escA(String(e.name || e.enroll));
      if (!calOf[e.enroll]) { en.push(`<b>${nm}</b> — can't see their calendar`); bn.push(`<b>${nm}</b> — ক্যালেন্ডার দেখা যাচ্ছে না`); return; }
      let done = 0, late = 0, noEv = 0;
      days.forEach(ds => {
        if (!working(ds) || onLeave(e.enroll, ds)) return;
        calOf[e.enroll].filter(c => typeof calOccursOn === 'function' && calOccursOn(c, ds)).forEach(c => {
          const st = typeof calStatusOn === 'function' ? calStatusOn(c, ds) : c.status;
          if (st === 'done') { done++; if (!String(c.evidence || '').trim()) noEv++; } else late++;
        });
      });
      tDone += done; tLate += late;
      en.push(`<b>${nm}</b> — ${done} done, ${late} late, ${noEv} without evidence`);
      bn.push(`<b>${nm}</b> — ${bnN(done)}টি শেষ, ${bnN(late)}টি বাকি, ${bnN(noEv)}টিতে evidence নেই`);
    });
    const one = from.slice(0, 7) === to.slice(0, 7);
    const span = one ? +from.slice(8) + '–' + dayEn(to) : dayEn(from) + ' – ' + dayEn(to);
    const spanB = one ? bnN(+from.slice(8)) + '–' + dayBn(to) : dayBn(from) + ' – ' + dayBn(to);
    return {
      key: 'team:' + from, kind: 'team',
      title: { en: `Your team last week (${span}): ${tDone} done, ${tLate} late`, bn: `গত সপ্তাহে আপনার টিম (${spanB}): ${bnN(tDone)}টি শেষ, ${bnN(tLate)}টি বাকি` },
      body: { en: en.join('<br>'), bn: bn.join('<br>') },
      action: null
    };
  }

  /* Figure alerts: Strategic Planning, the CBDO and the System Admin, from the 6th, about the month just reported */
  const GATE_LBL = { offline: 'Brand', pr: 'PR', digital: 'Digital' };
  const lakh = v => (Math.round(+v / 1e3) / 100).toFixed(2) + ' lakh';
  async function ruleFigures(ctx) {
    const m = ctx.me;
    if (!m || +ctx.today.slice(8, 10) < 6 || !(m.function_key === 'sp' || m.function_key === 'cbdo' || m.role === 'admin')) return null;
    const month = ymAdd(ctx.today.slice(0, 7), -1), prev = ymAdd(month, -1);
    const [cN, cP, sN] = await Promise.all([cloud.sb.rpc('mlr_offline_calc', { p_month: month + '-01' }), cloud.sb.rpc('mlr_offline_calc', { p_month: prev + '-01' }),
      cloud.sb.rpc('mlr_status', { p_month: month + '-01' })]);
    if (cN.error || cP.error || sN.error) return null;
    const before = {}; (cP.data || []).forEach(x => { before[x.sbu] = x; });
    const moves = [], nameOf = await unitNames();
    (cN.data || []).forEach(x => {
      const p = before[x.sbu]; if (!p) return;
      const bits = [];
      if (+p.revenue > 0 && x.revenue != null) {
        const pc = Math.round((+x.revenue - +p.revenue) / +p.revenue * 100);
        if (Math.abs(pc) > 25) bits.push(`revenue ${pc > 0 ? '+' : ''}${pc}% (${lakh(p.revenue)} → ${lakh(x.revenue)})`);
      }
      if (p.romi != null && x.romi != null && Math.abs(+x.romi - +p.romi) >= 25) bits.push(`ROMI ${Math.round(+p.romi)}% → ${Math.round(+x.romi)}%`);
      if (bits.length) moves.push(`<b>${escA(nameOf(x))}</b>: ${bits.join(', ')}`);
    });
    const missing = [];
    (sN.data || []).filter(x => x.status === 'missing').forEach(x => { const t = escA(nameOf(x)) + ' (' + (GATE_LBL[x.gate] || x.gate) + ')'; if (missing.indexOf(t) === -1) missing.push(t); });
    if (!moves.length && !missing.length) return null;
    const en = [], bn = [];
    if (moves.length) { en.push('Moved more than 25% from ' + monEn(prev) + ':<br>' + moves.join('<br>')); bn.push(monBn(prev) + ' থেকে ২৫%-এর বেশি পরিবর্তন:<br>' + moves.join('<br>')); }
    if (missing.length) { en.push('Not submitted: ' + missing.join(', ')); bn.push('জমা হয়নি: ' + missing.join(', ')); }
    const tEn = [moves.length ? plEn(moves.length, 'big change') : '', missing.length ? plEn(missing.length, 'report') + ' not submitted' : ''].filter(Boolean).join(', ');
    const tBn = [moves.length ? bnN(moves.length) + 'টি বড় পরিবর্তন' : '', missing.length ? bnN(missing.length) + 'টি রিপোর্ট জমা হয়নি' : ''].filter(Boolean).join(', ');
    return {
      key: 'fig:' + month + '-01', kind: 'figures',
      title: { en: `${monEn(month)} figures: ${tEn}`, bn: `${monBn(month)} মাসের হিসাব: ${tBn}` },
      body: { en: en.join('<br><br>'), bn: bn.join('<br><br>') },
      action: { go: 'mlr', label: { en: 'Open the reports', bn: 'রিপোর্ট খুলুন' } }
    };
  }

  /* ---------- MAYA learns (supabase/maya_learning.sql): the weekly note for editors, and answers for the asker ---------- */
  const dMonEn = ds => +ds.slice(8, 10) + ' ' + MON_EN[+ds.slice(5, 7) - 1].slice(0, 3);
  const dMonBn = ds => bnN(+ds.slice(8, 10)) + ' ' + MON_BN[+ds.slice(5, 7) - 1];
  const localStart = ds => new Date(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8, 10)).toISOString();
  async function ruleLearn(ctx) {
    const m = ctx.me;
    if (!m || !(m.role === 'admin' || m.function_key === 'sp') || !window.MAYALEARN) return null;
    const w = MAYALEARN.weekSpan(ctx.today), lo = localStart(w.from), hi = new Date(new Date(localStart(addDaysIso(w.to, 1))).getTime() - 1).toISOString();
    const q = await cloud.sb.from('maya_questions').select('id,question,qkey,status,created_at').gte('created_at', lo).lte('created_at', hi).limit(2000);
    if (q.error) return null;   /* before the SQL: no status column */
    const rows = (q.data || []).filter(x => x.status && x.status !== 'ignored');
    let bad = 0;
    if (m.role === 'admin') {
      const f = await cloud.sb.from('maya_feedback').select('id,vote,created_at').eq('vote', -1).gte('created_at', lo).lte('created_at', hi).limit(2000);
      if (!f.error) bad = (f.data || []).length;
    }
    if (!rows.length && !bad) return null;
    const by = {}, said = {};
    rows.forEach(x => { const k = x.qkey || String(x.question || '').toLowerCase().trim(); by[k] = (by[k] || 0) + 1; if (!said[k]) said[k] = x.question; });
    const top = Object.keys(by).sort((a, b) => by[b] - by[a]).slice(0, 5);
    const line = k => `“${escA(said[k])}”${by[k] > 1 ? ' ×' + by[k] : ''}`;
    return {
      key: 'learn:' + w.from, kind: 'learn',
      title: { en: plEn(rows.length, 'question') + " I couldn't answer last week" + (bad ? ', ' + plEn(bad, 'answer') + ' rated 👎' : ''),
        bn: `গত সপ্তাহে ${bnN(rows.length)}টি প্রশ্নের উত্তর দিতে পারিনি` + (bad ? `, ${bnN(bad)}টি উত্তরে 👎` : '') },
      body: top.length ? { en: top.map(line).join('<br>'), bn: top.map(line).join('<br>') } : null,
      action: { maya: 'unanswered questions' }
    };
  }
  async function ruleAnswered(ctx) {
    const m = ctx.me;
    if (!m || !m.enroll) return null;
    const since = new Date((ctx.now || new Date()).getTime() - 30 * 864e5).toISOString();
    const r = await cloud.sb.from('maya_questions').select('id,question,qkey,status,created_at,settled_at,enroll,policy_id').eq('enroll', m.enroll).in('status', ['answered', 'linked']).gte('settled_at', since).limit(100);
    if (r.error) return null;   /* before the SQL: no status column */
    /* a question linked to a policy the asker can't read gets no "here's the answer" */
    const pids = [...new Set((r.data || []).filter(x => x.status === 'linked' && x.policy_id).map(x => x.policy_id))];
    let readable = new Set();
    if (pids.length) { const p = await cloud.sb.from('maya_policies').select('id').in('id', pids); if (!p.error) readable = new Set((p.data || []).map(x => x.id)); }
    const canSee = x => x.status !== 'linked' || !x.policy_id || readable.has(x.policy_id);
    const latest = {};   /* the same question asked twice gets one follow-up */
    (r.data || []).filter(x => x.enroll === m.enroll && x.settled_at && x.question && canSee(x)).forEach(x => { const k = x.qkey || x.question; if (!latest[k] || x.created_at > latest[k].created_at) latest[k] = x; });
    return Object.keys(latest).map(k => {
      const x = latest[k], ds = isoOf(new Date(x.created_at)), q = String(x.question);
      return { key: 'answered:' + x.id, kind: 'answered',
        title: { en: `You asked “${q}” on ${dMonEn(ds)}. Here's the answer now.`, bn: `আপনি ${dMonBn(ds)} জিজ্ঞেস করেছিলেন “${q}”। এখন উত্তর আছে।` },
        body: null, action: { maya: q } };
    });
  }

  const RULES = { brief: ruleBrief, mlr: ruleMlr, kpi: ruleKpi, team: ruleTeam, figures: ruleFigures, learn: ruleLearn, answered: ruleAnswered, score: ctx => (window.SCORE ? SCORE.alerts(ctx) : null) };
  const todayIso = () => (typeof todayISO === 'function' ? todayISO() : new Date().toISOString().slice(0, 10));
  /* work out and store the alerts due now; keys made in this run. Without an argument it runs at most hourly. */
  async function run(now) {
    if (!on() || !cloud.ready) return [];
    if (!now) { if (A.lastRun && Date.now() - A.lastRun < 3600e3) return []; A.lastRun = Date.now(); }
    if (A.running) return [];
    A.running = true;
    const made = [];
    try {
      if (A.loadedFor !== me()) await reload();
      if (A.loadedFor !== me() || !(await refreshMutes())) return made;
      const ctx = { today: now ? isoOf(now) : todayIso(), now: now || new Date(), me: cloud.me };
      for (const k of Object.keys(RULES)) {
        let out = null;
        try { out = await RULES[k](ctx); } catch (e) { out = null; }
        for (const a of [].concat(out || [])) if (await add(a)) made.push(a.key);
      }
    } finally { A.running = false; }
    return made;
  }
  const isoOf = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  A.afterLoad = () => run();

  Object.assign(A, { reload, load, add, list, unseen, markSeen, mute, muted, pick, lang, run, runAction, rules: RULES, signedIn: () => on() });
})();
