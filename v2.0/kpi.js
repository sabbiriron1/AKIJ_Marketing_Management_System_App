/* =========================================================================
   My KPIs + Admin → KPI Responses — loaded after the main app script.
   Each marketing employee reports their monthly KPI achievement, activities,
   evidence and next-3-month plans. The KPI list, targets, scoring and the
   Marketing-Led Revenue SBU roll-up live in the "AR Marketing – Monthly
   Activity Calendar" Google Sheet; its Apps Script web app is the backend.
   Every call carries the person's Supabase sign-in token; the script checks
   it with Supabase and uses the Enroll ID on the MMS team list.
   ========================================================================= */
(function () {
  'use strict';
  const API = 'https://script.google.com/macros/s/AKfycbxGwG2t9eLzC8NbTaJzcwhHJXGbmraPMhZOKQyrRZ87xoRNTLmSiryBxGE0yiNVSCh6/exec';
  const K = window.KPIM = {
    init: null, initErr: '', busy: false, month: '', data: null, loading: false, err: '', draft: null, msg: null, saving: false,
    adm: { rows: null, checks: [], busy: false, err: '', month: '', fn: '', type: '', q: '' }
  };

  /* ---------- helpers ---------- */
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !!cloud.sb;
  const isPct = u => /%/.test(String(u || ''));
  const pctTxt = v => v == null || v === '' || isNaN(+v) ? '—' : Math.round(+v * 1000) / 10 + '%';
  const unitTxt = u => u && !isPct(u) && String(u).trim() !== '#' ? ' ' + esc(u) : '';
  function refresh(view) { if (ui.view === view) renderView(); }
  async function call(action, body) {
    const s = await cloud.sb.auth.getSession();
    const token = s && s.data && s.data.session && s.data.session.access_token;
    if (!token) throw new Error('Your sign-in has expired. Please reload the page.');
    let r;
    try { r = await fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({ action, token }, body || {})) }); }
    catch (e) { throw new Error('Could not reach the KPI service. Check your connection and try again.'); }
    if (!r.ok) throw new Error('The KPI service did not answer (' + r.status + ').');
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || 'Unknown error');
    return j.data;
  }
  const loadingBox = t => `<div class="card kpim-wait"><span class="kpim-spin"></span>${esc(t)}</div>`;
  const errBox = (t, action) => `<div class="callout kpim-err">${icon('alert', 18)}<div>${esc(t)}${action ? ` <button type="button" class="btn sm" data-action="${action}">Try again</button>` : ''}</div></div>`;

  /* ---------- employee: loading ---------- */
  function ensureInit() {
    if (K.init || K.busy || K.initErr) return;
    K.busy = true;
    call('init').then(d => {
      K.init = d;
      if (!K.month || !d.months.some(m => m.key === K.month)) K.month = d.months.length ? d.months[0].key : '';
    }).catch(e => { K.initErr = e.message; })
      .finally(() => { K.busy = false; if (K.init && K.init.kpis) loadMonth(K.month); else refresh('kpi'); });
  }
  function loadMonth(m) {
    K.month = m; K.data = null; K.err = ''; K.draft = null; K.loading = true; refresh('kpi');
    call('load', { month: m }).then(d => { K.data = d; }).catch(e => { K.err = e.message; })
      .finally(() => { K.loading = false; refresh('kpi'); });
  }

  /* ---------- employee: the form ---------- */
  function actRow(a) {
    a = a || {};
    return `<tr data-row>
      <td class="kpim-n"><span></span><button type="button" class="kpim-del" data-action="kpim-del-row" title="Remove this row" aria-label="Remove this row">×</button></td>
      <td><input type="date" class="input" data-a="adate" value="${esc(a.adate)}" aria-label="Start date"></td>
      <td><input type="date" class="input" data-a="edate" value="${esc(a.edate)}" aria-label="End date"></td>
      <td><textarea class="input" rows="1" data-a="act" aria-label="Activity done">${esc(a.act)}</textarea></td>
      <td><input type="url" class="input" data-a="evid" placeholder="https:// (required)" value="${esc(a.evid)}" aria-label="Evidence link"></td></tr>`;
  }
  function actsTable(code, rows) {
    return `<div class="table-wrap flat"><table class="data-table kpim-acts">
      <thead><tr><th class="kpim-n">#</th><th style="width:150px">Start date</th><th style="width:150px">End date <small>(blank = one day)</small></th><th>Activity done (what &amp; where)</th><th style="width:30%">Evidence link</th></tr></thead>
      <tbody>${(rows.length ? rows : [{}]).map(actRow).join('')}</tbody></table></div>
      <button type="button" class="btn sm mt-8" data-action="kpim-add-row" data-code="${esc(code)}">${icon('plus', 14)}<span>Add activity row</span></button>`;
  }
  function reviewHtml(k, dr) {
    const v = k.rev;
    if (!v || !v.review || !v.review.length) return '';
    const draft = {}; ((dr && dr.review) || []).forEach(r => { draft[r.key] = r; });
    return `<div class="kpim-sec">Review – SBU revenue you check</div>
      <p class="kpim-note">Correct an achievement if needed and tick <b>Lock</b> to approve it (once locked nobody can change it), then press Submit.</p>
      <div class="table-wrap flat"><table class="data-table kpim-sbt"><thead><tr><th>SBU</th><th>Entered by</th><th class="num">Target</th><th>Achievement (${esc(k.uom || '')})</th><th>Lock</th></tr></thead><tbody>
      ${v.review.map(r => {
        const c = `<td>${esc(r.sbu)}</td><td>${esc(r.who)}${r.note ? `<br><small class="kpim-muted">${esc(r.note)}</small>` : ''}</td><td class="num">${esc(r.target)}</td>`;
        if (!r.submitted) return `<tr>${c}<td colspan="2"><i class="kpim-muted">Not submitted yet</i></td></tr>`;
        if (r.locked) return `<tr>${c}<td>${esc(r.ach)}</td><td>🔒 Locked</td></tr>`;
        const d = draft[r.key];
        return `<tr data-rv="${esc(r.key)}">${c}<td><input class="input kpim-rva" inputmode="decimal" value="${esc(d ? d.ach : r.ach)}"></td>
          <td><label class="kpim-lock"><input type="checkbox" class="kpim-rvl"${d && d.lock ? ' checked' : ''}> Lock</label></td></tr>`;
      }).join('')}</tbody></table></div>`;
  }
  function autoCard(k, d, dr) {
    const v = k.rev, s = k.saved || {}, auto = v.type !== 'src', u = unitTxt(k.uom);
    let h = `<div class="card kpim-card" data-code="${esc(k.code)}">
      <div class="kpim-h"><h3>${esc(k.code)} — ${esc(k.name)}</h3>${badge(auto ? 'Filled automatically' : 'Locked', auto ? 'info' : 'neutral')}</div>
      <div class="kpim-meta">UoM: <b>${esc(k.uom || '—')}</b>${k.wt !== '' ? ' · Weight: ' + esc(pctTxt(k.wt)) : ''}</div>
      <div class="kpim-pills"><span class="kpim-pill">Target ${esc(d.month.label)}: <b>${k.target !== '' ? esc(k.target) + u : 'not set'}</b></span>
        <span class="kpim-pill dim">Achievement: <b>${auto ? (v.ach !== '' ? esc(v.ach) + u : 'nothing entered yet') : (s.ach ? esc(s.ach) + u : '—')}</b></span></div>`;
    if (auto) {
      h += `<div class="callout kpim-auto">${icon('sparkle', 16)}<div>Filled automatically – ${esc(v.desc)}. You do not need to enter this KPI: it updates as soon as the SBU figures change.</div></div>
        <div class="table-wrap flat"><table class="data-table kpim-sbt"><thead><tr><th>SBU</th><th>Entered by</th><th class="num">Target</th><th class="num">Achievement</th></tr></thead><tbody>
        ${v.parts.map(p => `<tr><td>${esc(p.sbu)}${p.locked ? ' 🔒' : ''}</td><td>${esc(p.who)}</td><td class="num">${esc(p.target)}</td><td class="num">${p.submitted ? esc(p.ach) : '<i class="kpim-muted">not yet</i>'}</td></tr>`).join('')}
        </tbody></table></div>`;
      if (v.acts && v.acts.length) h += `<details class="kpim-det"><summary>Activities &amp; evidence from the SBUs (${v.acts.length})</summary>${v.acts.map((a, i) => `<p>${i + 1}. ${esc(a.act)} · ${esc(a.date)} · ${linkify(a.evid)}</p>`).join('')}</details>`;
    } else h += `<div class="callout kpim-auto">${icon('shield', 16)}<div>${esc(v.sbu)} figure ${esc(v.note)}. It can no longer be changed.</div></div>`;
    return h + reviewHtml(k, dr) + '</div>';
  }
  function srcNote(k) {
    const v = k.rev;
    if (!v || v.type !== 'src') return '';
    return `<div class="callout kpim-auto">${icon('target', 16)}<div>You enter <b>${esc(v.sbu)}</b>’s Marketing-Led Revenue for the whole SBU.${v.open && v.partner ? ' Whoever submits first between you and ' + esc(v.partner) + ' enters it; the other one reviews it.' : ''}${v.reviewers ? ' Reviewed by ' + esc(v.reviewers) + '.' : ''}${v.note ? ' <b>' + esc(v.note) + '</b>' : ''}</div></div>`;
  }
  function kpiCard(k, d, i) {
    const dr = K.draft && K.draft[k.code];
    if (k.rev && (k.rev.type === 'copy' || k.rev.type === 'sum' || (k.rev.type === 'src' && k.rev.locked))) return autoCard(k, d, dr);
    const s = k.saved || {}, p = dr ? [dr.p1, dr.p2, dr.p3] : (s.p || ['', '', '']);
    const ach = dr ? dr.ach : s.ach, rows = dr ? dr.acts : (s.acts || []);
    const unit = k.uom ? `<span class="kpim-unit">${esc(k.uom)}</span>` : '';
    return `<div class="card kpim-card" data-code="${esc(k.code)}">
      <div class="kpim-h"><h3>${esc(k.code)} — ${esc(k.name)}</h3>${k.saved && k.saved.p ? badge('Saved', 'success') : ''}</div>
      <div class="kpim-meta">UoM: <b>${esc(k.uom || '—')}</b> · Frequency: ${esc(k.freq || '—')}${k.dir ? ' · Better when: ' + (String(k.dir).toLowerCase() === 'min' ? 'lower' : 'higher') : ''}</div>
      <div class="kpim-pills"><span class="kpim-pill">Target ${esc(d.month.label)}: <b>${k.target !== '' ? esc(k.target) + unitTxt(k.uom) : 'not set'}</b></span>
        ${k.wt !== '' ? `<span class="kpim-pill wt">Weight: <b>${esc(pctTxt(k.wt))}</b> of your monthly score</span>` : ''}</div>
      ${srcNote(k)}
      <details class="kpim-det"${i === 0 ? ' open' : ''}><summary>Target definition &amp; KPI description</summary>
        ${k.tdef ? `<p><b>Target:</b> ${esc(k.tdef)}</p>` : ''}${k.desc ? `<p><b>Description:</b> ${esc(k.desc)}</p>` : ''}
        ${k.measure ? `<p><b>How it is measured:</b> ${esc(k.measure)}</p>` : ''}${k.evreq ? `<p><b>Evidence required:</b> ${esc(k.evreq)}</p>` : ''}</details>
      <div class="kpim-sec">Achievement – ${esc(d.month.label)}</div>
      <div class="kpim-ach"><input class="input" data-f="ach" inputmode="decimal" value="${esc(ach)}"${isPct(k.uom) ? ' placeholder="e.g. 10 or 10% (not 0.1)"' : ''} aria-label="Achievement">${unit}</div>
      <div class="kpim-sec">Activities &amp; evidence – ${esc(d.month.label)}</div>
      <p class="kpim-note">Add a row per activity, each with an evidence link. Dates: start + end for work over several days, start only for one day, both blank when it ran across the whole month. One row with one evidence file can cover a month's result.</p>
      ${actsTable(k.code, rows)}
      <div class="kpim-sec">Planned achievement – next 3 months</div>
      <p class="kpim-note">Optional where a target is set. <b class="kpim-req">Required</b> where the month has no target yet.</p>
      <div class="kpim-plans">${d.next.map((n, j) => {
        const req = k.nextTargets[j] === '';
        return `<div class="field"><label>${esc(n.label)} · ${req ? '<span class="kpim-req">no target – enter yours *</span>' : 'target ' + esc(k.nextTargets[j])}</label>
          <div class="kpim-ach"><input class="input" data-f="p${j + 1}" inputmode="decimal"${req ? ' data-req="1" placeholder="Required"' : ''} value="${esc(p[j])}">${unit}</div></div>`;
      }).join('')}</div>
    </div>`;
  }
  /* read the form (validate = mark and list problems) */
  function collect(validate) {
    const errs = [], entries = [];
    $$('#kpimForm .kpim-card').forEach(c => {
      const code = c.dataset.code, e = { code, acts: [], review: [] };
      $$('[data-f]', c).forEach(x => {
        e[x.dataset.f] = x.value.trim();
        if (validate && x.dataset.req && !x.value.trim()) { x.classList.add('kpim-bad'); errs.push(code + ': enter your planned target for the month with no target'); }
      });
      $$('tr[data-row]', c).forEach((tr, i) => {
        const a = {};
        $$('[data-a]', tr).forEach(x => { a[x.dataset.a] = x.value.trim(); });
        if (!a.adate && !a.edate && !a.act && !a.evid) return;
        if (validate) {
          const bad = (f, msg) => { tr.querySelector('[data-a=' + f + ']').classList.add('kpim-bad'); errs.push(code + ' row ' + (i + 1) + ': ' + msg); };
          if (a.adate && a.edate && a.edate < a.adate) bad('edate', 'end date is before the start date');
          if (!a.act) bad('act', 'activity done missing');
          if (!/^https?:\/\/\S+/i.test(a.evid)) bad('evid', 'evidence link required (http:// or https://)');
        }
        e.acts.push(a);
      });
      $$('tr[data-rv]', c).forEach(tr => e.review.push({ key: tr.dataset.rv, ach: tr.querySelector('.kpim-rva').value.trim(), lock: tr.querySelector('.kpim-rvl').checked }));
      entries.push(e);
    });
    return { entries, errs };
  }
  /* keep what the person typed when the page is drawn again */
  function captureDraft() {
    if (!document.getElementById('kpimForm') || !K.data) return;
    const d = {};
    collect(false).entries.forEach(e => { d[e.code] = e; });
    K.draft = d;
  }
  function renderPage() {
    captureDraft();
    const months = K.init && K.init.months ? K.init.months : [];
    const tools = on() && K.init && K.init.kpis ? `<select class="input" data-kpim-change="month" aria-label="Reporting month">${months.map(m => `<option value="${esc(m.key)}"${m.key === K.month ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select>
      <button type="button" class="btn" data-action="kpim-reload">${icon('activity', 15)}<span>Refresh</span></button>` : '';
    const head = pageHead('My work', 'My KPIs', 'Report each KPI for the month: achievement, the activities behind it with evidence, and your plan for the next three months. You can come back and update the month any time.', tools);
    if (!on()) return head + emptyState('target', 'Sign in to report your KPIs', 'My KPIs works with your MMS sign-in, so your report is saved under your own Enroll ID.');
    if (isGuest()) return head + emptyState('target', 'No KPIs for this account', 'KPIs are reported by marketing team members on the team list.');
    ensureInit();
    if (K.initErr) return head + errBox(K.initErr, 'kpim-retry');
    if (!K.init) return head + loadingBox('Loading your KPIs…');
    if (!K.init.kpis) return head + emptyState('target', 'No KPIs set for you yet', 'Your Enroll ID ' + K.init.me.enroll + ' has no KPIs in the KPI List. Ask Strategic Planning to add them.');
    if (K.err) return head + errBox(K.err, 'kpim-reload');
    if (K.loading || !K.data) return head + loadingBox('Loading ' + ((months.find(m => m.key === K.month) || {}).label || 'the month') + '…');
    const d = K.data, msg = K.msg ? `<div class="callout kpim-${K.msg.tone}">${icon(K.msg.tone === 'ok' ? 'check' : 'alert', 18)}<div>${K.msg.html}</div></div>` : '';
    return head + msg + `
      <div class="card kpim-who"><b>${esc(d.emp)}</b> · ${esc(d.func)} · Enroll ${esc(d.enroll)}<br>
        <span class="kpim-muted">Reporting month: <b>${esc(d.month.label)}</b> · ${d.kpis.length} KPIs · fill what applies this month; leave the rest blank.</span></div>
      <form id="kpimForm" onsubmit="return false">${d.kpis.map((k, i) => kpiCard(k, d, i)).join('')}</form>
      <div class="kpim-bar"><span class="kpim-muted">${d.kpis.length} KPIs for ${esc(d.month.label)}</span>
        <button type="button" class="btn primary" data-action="kpim-save"${K.saving ? ' disabled' : ''}>${icon('send', 15)}<span>${K.saving ? 'Saving…' : 'Submit KPI report'}</span></button></div>`;
  }
  function renum(tb) { $$('tr', tb).forEach((r, i) => { r.cells[0].firstChild.textContent = i + 1; }); }
  function afterRender() { $$('#kpimForm .kpim-acts tbody').forEach(renum); }
  function save() {
    $$('#kpimForm .kpim-bad').forEach(x => x.classList.remove('kpim-bad'));
    const c = collect(true);
    if (c.errs.length) {
      K.msg = { tone: 'err', html: 'Please fix ' + c.errs.length + ' item' + (c.errs.length > 1 ? 's' : '') + ' (marked in red):<br>' + c.errs.slice(0, 8).map(esc).join('<br>') + (c.errs.length > 8 ? '<br>…' : '') };
      const keep = c.entries; K.draft = {}; keep.forEach(e => { K.draft[e.code] = e; });
      renderView(); setTimeout(() => c.errs.length && collect(true), 0); window.scrollTo(0, 0); return;
    }
    K.saving = true; K.msg = null; renderView();
    call('submit', { month: K.month, entries: c.entries }).then(r => {
      K.msg = { tone: r.short && r.short.length ? 'err' : 'ok', html: 'Saved ' + r.n + ' KPI' + (r.n === 1 ? '' : 's') + ' for ' + esc(K.data.month.label) + '. Thank you! You can update and submit again any time this month.' };
      toast('KPI report saved.', 'success');
      K.saving = false; loadMonth(K.month);
    }).catch(e => {
      K.saving = false; K.msg = { tone: 'err', html: esc(e.message) };
      renderView(); window.scrollTo(0, 0);
    });
  }

  /* ---------- admin: KPI Responses ---------- */
  function loadAdmin() {
    const a = K.adm;
    a.busy = true; a.err = ''; refresh('admin');
    call('responses').then(d => {
      a.rows = d.rows; a.checks = d.checks || [];
      const ms = [...new Set(d.rows.map(r => r.month))].sort().reverse();
      if (!a.month || (a.month !== 'all' && ms.indexOf(a.month) === -1)) a.month = ms[0] || 'all';
    }).catch(e => { a.err = e.message; }).finally(() => { a.busy = false; refresh('admin'); });
  }
  const mLabel = m => { if (!m || m === 'all') return 'All months'; const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }); };
  function admRows() {
    const a = K.adm;
    return (a.rows || []).filter(r => (a.month === 'all' || r.month === a.month) && (!a.fn || r.func === a.fn) && (!a.type || r.type === a.type));
  }
  function renderAdmin() {
    if (!on()) return emptyState('shield', 'Sign in as the System Admin', 'KPI Responses reads the live KPI sheet, so it needs your MMS sign-in.');
    const a = K.adm;
    if (!a.rows && !a.busy && !a.err) loadAdmin();
    if (a.err) return errBox(a.err, 'kpim-adm-reload');
    if (!a.rows) return loadingBox('Loading KPI responses…');
    const months = [...new Set(a.rows.map(r => r.month))].sort().reverse();
    const fns = [...new Set(a.rows.map(r => r.func))].sort();
    const rows = admRows();
    const emps = {}; rows.forEach(r => { (emps[r.enroll] = emps[r.enroll] || { wsc: 0 }).wsc += +r.wsc || 0; });
    const pcts = rows.filter(r => r.pct != null).map(r => +r.pct);
    const avgPct = pcts.length ? pcts.reduce((x, y) => x + y, 0) / pcts.length : null;
    const scores = Object.keys(emps).map(k => emps[k].wsc);
    const avgScore = scores.length ? scores.reduce((x, y) => x + y, 0) / scores.length : null;
    const sel = (f, opts, cur, all) => `<select class="input filter-select" data-kpim-change="adm-${f}" aria-label="${esc(all)}">${all ? `<option value="">${esc(all)}</option>` : ''}${opts.map(o => `<option value="${esc(o.v)}"${o.v === cur ? ' selected' : ''}>${esc(o.t)}</option>`).join('')}</select>`;
    const trs = rows.map(r => {
      const s = (r.emp + ' ' + r.enroll + ' ' + r.code + ' ' + r.name + ' ' + r.func).toLowerCase();
      const tone = r.type === 'Auto' ? 'info' : r.type === 'Demo' ? 'purple' : 'success';
      const chk = r.check ? badge(r.check, r.check === 'Verified' ? 'success' : r.check === 'Rejected' ? 'danger' : 'warning') : '<span class="kpim-muted">—</span>';
      return `<tr data-s="${esc(s)}">
        <td><b>${esc(r.emp)}</b><br><small class="kpim-muted">${esc(r.enroll)} · ${esc(r.func)}</small></td>
        <td>${esc(r.code)}<br><small class="kpim-muted">${esc(r.name)}</small></td>
        <td class="num">${esc(r.target || '—')}${r.target ? unitTxt(r.uom) : ''}</td>
        <td class="num">${esc(r.ach || '—')}${r.ach ? unitTxt(r.uom) : ''}</td>
        <td class="num">${esc(pctTxt(r.pct))}</td><td class="num">${esc(pctTxt(r.wt))}</td><td class="num">${esc(pctTxt(r.wsc))}</td>
        <td class="num">${r.nact == null ? '—' : esc(r.nact)}</td><td>${chk}</td><td>${badge(r.type, tone)}</td>
        <td><small>${esc(r.at)}</small></td>
        <td class="kpim-actions">${iconBtn('kpim-view', r.key, 'view', 'View')}${r.type === 'Auto' ? '' : iconBtn('kpim-edit', r.key, 'edit', 'Edit')}${iconBtn('kpim-delete', r.key, 'trash', 'Delete', 'danger-hover')}</td></tr>`;
    }).join('');
    return `
      <div class="toolbar mt-16">
        ${sel('month', [{ v: 'all', t: 'All months' }].concat(months.map(m => ({ v: m, t: mLabel(m) }))), a.month)}
        ${sel('fn', fns.map(f => ({ v: f, t: f })), a.fn, 'All functions')}
        ${sel('type', [{ v: 'Live', t: 'Live' }, { v: 'Demo', t: 'Demo' }, { v: 'Auto', t: 'Auto (revenue roll-up)' }], a.type, 'All types')}
        <div class="search-box">${icon('search', 16)}<input type="text" data-kpim-search value="${esc(a.q)}" placeholder="Search employee, enroll or KPI" autocomplete="off"></div>
        <div class="toolbar-spacer"></div>
        <button type="button" class="btn sm" data-action="kpim-adm-reload">${icon('activity', 14)}<span>Refresh</span></button>
        <button type="button" class="btn sm" data-action="kpim-csv">${icon('download', 14)}<span>Export CSV</span></button>
      </div>
      <div class="stat-grid">
        ${statCard('KPI reports', String(rows.length), mLabel(a.month))}
        ${statCard('Employees reported', String(Object.keys(emps).length), 'with at least one KPI')}
        ${statCard('Avg achievement', avgPct == null ? '—' : pctTxt(avgPct), 'of target, per KPI')}
        ${statCard('Avg monthly score', avgScore == null ? '—' : pctTxt(avgScore), 'weighted, per employee', avgScore == null ? '' : avgScore >= 0.95 ? 'success' : avgScore >= 0.8 ? '' : 'danger')}
      </div>
      <div class="table-wrap mt-16"><table class="data-table kpim-adm">
        <thead><tr><th>Employee</th><th>KPI</th><th class="num">Target</th><th class="num">Achievement</th><th class="num">Ach %</th><th class="num">Weight</th><th class="num">Score</th><th class="num">Activities</th><th>Manager check</th><th>Type</th><th>Submitted</th><th></th></tr></thead>
        <tbody>${trs || `<tr><td colspan="12">${emptyState('target', 'No KPI reports', 'Nothing matches these filters yet.')}</td></tr>`}</tbody>
      </table></div>
      <div class="callout mt-16">${icon('clipboard', 18)}<div><b>Same data as the KPI sheet.</b> Reports come from the "KPI Achievement" tab of the Monthly Activity Calendar sheet (the MMS and the KPI web form both write there). Score = achievement % capped at 100% × weight. <b>Auto</b> rows are the Marketing-Led Revenue roll-up and change only when the SBU inputter's report changes. Edits here follow the same rules as the sheet's Data Responses tab.</div></div>`;
  }
  function applySearch() {
    const q = K.adm.q.toLowerCase().trim();
    $$('.kpim-adm tbody tr[data-s]').forEach(tr => { tr.style.display = !q || tr.dataset.s.indexOf(q) !== -1 ? '' : 'none'; });
  }
  const rowOf = key => (K.adm.rows || []).find(r => r.key === key);
  function modal(title, sub, body, foot) {
    $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal lg" role="dialog" aria-modal="true">
      <div class="modal-head"><div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <div class="modal-body">${body}</div><div class="modal-foot">${foot}</div></div></div>`;
    document.body.classList.add('modal-open');
  }
  function viewRow(key) {
    const r = rowOf(key); if (!r) return;
    const u = unitTxt(r.uom), line = (l, v) => `<tr><th>${esc(l)}</th><td>${v}</td></tr>`;
    const pre = t => `<div class="kpim-pre">${linkify(t || '—')}</div>`;
    modal(r.emp + ' · ' + r.code, r.name + ' · ' + mLabel(r.month), `<div class="table-wrap flat"><table class="data-table kpim-kv"><tbody>
      ${line('Function / Enroll', esc(r.func) + ' · ' + esc(r.enroll))}${line('Target', esc(r.target || '—') + (r.target ? u : ''))}
      ${line('Achievement', esc(r.ach || '—') + (r.ach ? u : '') + ' · ' + esc(pctTxt(r.pct)) + ' of target')}
      ${line('Weight · Score', esc(pctTxt(r.wt)) + ' · ' + esc(pctTxt(r.wsc)))}
      ${line('Activities', pre(r.act))}${line('Dates', pre(r.adate))}${line('Evidence', pre(r.evid))}
      ${line('Planned', [[r.p1m, r.p1], [r.p2m, r.p2], [r.p3m, r.p3]].filter(x => x[0]).map(x => esc(x[0]) + ': ' + esc(x[1] || '—')).join(' · ') || '—')}
      ${line('Manager check', esc(r.check || '—'))}${line('Remarks', esc(r.remark || '—'))}${r.review ? line('Revenue review', esc(r.review)) : ''}
      ${line('Type · Submitted', esc(r.type) + ' · ' + esc(r.at))}</tbody></table></div>`,
      `${r.type === 'Auto' ? '' : `<button type="button" class="btn" data-action="kpim-edit" data-id="${esc(key)}">${icon('edit', 14)}<span>Edit</span></button>`}<button type="button" class="btn primary" data-action="close-modal">Close</button>`);
  }
  function editRow(key) {
    const r = rowOf(key); if (!r) return;
    const fld = (id, label, val, attrs, full) => `<div class="field${full ? ' full' : ''}"><label for="kpimE_${id}">${label}</label>${attrs === 'ta' ? `<textarea id="kpimE_${id}" class="input" rows="4">${esc(val)}</textarea>` : `<input id="kpimE_${id}" class="input" value="${esc(val)}"${attrs || ''}>`}</div>`;
    const chk = `<div class="field"><label for="kpimE_check">Manager check</label><select id="kpimE_check" class="input"><option value="">—</option>${K.adm.checks.map(c => `<option${c === r.check ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div>`;
    modal('Edit · ' + r.emp + ' · ' + r.code, r.name + ' · ' + mLabel(r.month), `
      <p class="kpim-note">Activities, dates and evidence are numbered lists: one line per activity, the same number of lines in all three. Dates: 10-Dec-2026, 10-Dec-2026 to 15-Dec-2026, or Full month. ${isPct(r.uom) ? 'This KPI is in %: type 10 or 10%.' : ''}</p>
      <div class="form-grid">
        ${fld('ach', 'Achievement (' + esc(r.uom || '') + ')', r.ach, ' inputmode="decimal"')}${chk}
        ${fld('act', 'Activities (what &amp; where)', r.act, 'ta', true)}${fld('adate', 'Activity dates', r.adate, 'ta', true)}${fld('evid', 'Evidence links', r.evid, 'ta', true)}
        ${fld('p1', 'Planned ' + esc(r.p1m || 'month 1'), r.p1, ' inputmode="decimal"')}${fld('p2', 'Planned ' + esc(r.p2m || 'month 2'), r.p2, ' inputmode="decimal"')}
        ${fld('p3', 'Planned ' + esc(r.p3m || 'month 3'), r.p3, ' inputmode="decimal"')}${fld('remark', 'Remarks', r.remark)}
      </div><div id="kpimEditErr"></div>`,
      `<button type="button" class="btn" data-action="close-modal">Cancel</button><button type="button" class="btn primary" data-action="kpim-edit-save" data-id="${esc(key)}">Save changes</button>`);
  }
  function saveEdit(key, btn) {
    const r = rowOf(key); if (!r) return;
    const g = id => ($('#kpimE_' + id) || {}).value || '';
    const fields = { ach: g('ach'), check: g('check'), act: g('act'), adate: g('adate'), evid: g('evid'), p1: g('p1'), p2: g('p2'), p3: g('p3'), remark: g('remark') };
    btn.disabled = true; btn.textContent = 'Saving…';
    call('edit', { key, ver: r.ver, fields }).then(() => { closeModal(); toast('KPI report updated.', 'success'); loadAdmin(); })
      .catch(e => { btn.disabled = false; btn.textContent = 'Save changes'; const box = $('#kpimEditErr'); if (box) box.innerHTML = errBox(e.message); });
  }
  function delRow(key) {
    const r = rowOf(key); if (!r) return;
    const auto = r.type === 'Auto' ? '\n\nThis is an automatic revenue row: it comes back while the SBU inputter\'s report exists.' : '';
    if (!window.confirm('Delete ' + r.emp + '’s ' + r.code + ' report for ' + mLabel(r.month) + '? Its activities are removed from the calendar too. This cannot be undone.' + auto)) return;
    call('delete', { key, ver: r.ver }).then(() => { toast('KPI report deleted.', 'success'); loadAdmin(); }).catch(e => toast(e.message, 'danger'));
  }
  function csv() {
    const cols = [['month', 'Month'], ['func', 'Function'], ['emp', 'Employee'], ['enroll', 'Enroll'], ['code', 'KPI Code'], ['name', 'KPI Name'], ['uom', 'UoM'], ['target', 'Target'], ['ach', 'Achievement'],
      ['pct', 'Achievement %'], ['wt', 'Weight'], ['wsc', 'Weighted Score'], ['act', 'Activities'], ['adate', 'Activity Dates'], ['evid', 'Evidence Links'], ['p1m', 'Plan Month 1'], ['p1', 'Planned 1'],
      ['p2m', 'Plan Month 2'], ['p2', 'Planned 2'], ['p3m', 'Plan Month 3'], ['p3', 'Planned 3'], ['check', 'Manager Check'], ['remark', 'Remarks'], ['review', 'Revenue Review'], ['type', 'Type'], ['at', 'Submitted At']];
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const text = '\ufeff' + [cols.map(c => q(c[1])).join(',')].concat(admRows().map(r => cols.map(c => q(r[c[0]])).join(','))).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = 'KPI Responses ' + mLabel(K.adm.month) + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ---------- styles ---------- */
  const css = document.createElement('style');
  css.textContent = `
    .kpim-card{margin-bottom:14px}.kpim-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.kpim-h h3{margin:0;font-size:15px}
    .kpim-meta,.kpim-muted{color:var(--text-2);font-size:12.5px}.kpim-meta{margin:4px 0 10px}
    .kpim-pills{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}.kpim-pill{background:var(--warning-soft);border-radius:999px;padding:5px 12px;font-size:13px}
    .kpim-pill.wt{background:var(--success-soft)}.kpim-pill.dim{background:var(--neutral-soft)}
    .kpim-sec{font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--primary);margin:14px 0 6px}
    .kpim-note{font-size:12.5px;color:var(--text-2);margin:0 0 8px}.kpim-req{color:var(--danger)}
    .kpim-ach{display:flex;align-items:stretch;max-width:340px}.kpim-ach .input{flex:1;min-width:0}.kpim-unit{display:flex;align-items:center;padding:0 10px;font-size:12px;color:var(--text-2);background:var(--neutral-soft);border:1px solid var(--border);border-left:0;border-radius:0 var(--radius-sm) var(--radius-sm) 0}
    .kpim-ach .input:not(:last-child){border-top-right-radius:0;border-bottom-right-radius:0}
    .kpim-plans{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}@media(max-width:760px){.kpim-plans{grid-template-columns:1fr}}
    .kpim-acts{min-width:720px;table-layout:fixed}.kpim-acts td{padding:4px;vertical-align:top}
    .kpim-acts th,.kpim-sbt th{white-space:normal;text-transform:none;letter-spacing:0;font-size:12.5px;line-height:1.3}.kpim-acts th small{font-weight:400}.kpim-acts .input{width:100%}.kpim-acts textarea{resize:vertical;min-height:38px}
    .kpim-n{width:52px;text-align:center}.kpim-n span{display:block;font-size:12px;color:var(--text-2)}.kpim-del{border:0;background:none;color:var(--danger);font-size:16px;cursor:pointer;line-height:1}
    .kpim-det{font-size:13px;margin:6px 0 4px}.kpim-det summary{cursor:pointer;font-weight:600;color:var(--primary)}.kpim-det p{margin:6px 0}
    .kpim-auto{margin:8px 0}.kpim-bad{outline:2px solid var(--danger)!important;background:var(--danger-soft)!important}
    .kpim-bar{position:sticky;bottom:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 104px 12px 16px;margin-top:8px;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow)}
    .kpim-who{margin-bottom:14px}.kpim-err,.kpim-ok{margin-bottom:14px}.kpim-err{border-color:var(--danger);background:var(--danger-soft)}.kpim-ok{border-color:var(--success);background:var(--success-soft)}
    .kpim-wait{display:flex;align-items:center;gap:10px;color:var(--text-2)}.kpim-spin{width:16px;height:16px;border:2px solid var(--border);border-top-color:var(--primary);border-radius:50%;animation:kpimspin .8s linear infinite}
    @keyframes kpimspin{to{transform:rotate(360deg)}}.kpim-lock{display:flex;align-items:center;gap:6px;font-weight:400}.kpim-lock input{width:auto}
    .kpim-adm td{vertical-align:top}.kpim-actions{white-space:nowrap}.kpim-pre{white-space:pre-wrap;word-break:break-word}.kpim-kv th{width:170px;text-align:left;vertical-align:top}
    .mt-8{margin-top:8px}`;
  document.head.appendChild(css);

  /* ---------- wiring into the app ---------- */
  VIEWS.kpi = { title: 'My KPIs', render: () => { setTimeout(afterRender, 0); return renderPage(); } };
  const home = NAV.find(g => (g.items || []).some(i => i.view === 'tasks'));
  if (home && !home.items.some(i => i.view === 'kpi')) home.items.splice(home.items.findIndex(i => i.view === 'tasks'), 0, { view: 'kpi', label: 'My KPIs', icon: 'target' });

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="kpim-"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const a = el.dataset.action;
    if (a === 'kpim-add-row') { const tb = el.closest('.kpim-card').querySelector('.kpim-acts tbody'); tb.insertAdjacentHTML('beforeend', actRow({})); renum(tb); tb.lastElementChild.querySelector('input').focus(); }
    else if (a === 'kpim-del-row') { const tr = el.closest('tr'), tb = tr.parentNode; if (tb.rows.length > 1) tr.remove(); else $$('[data-a]', tr).forEach(x => { x.value = ''; }); renum(tb); captureDraft(); }
    else if (a === 'kpim-save') save();
    else if (a === 'kpim-reload') { K.msg = null; if (K.init) loadMonth(K.month); else { K.initErr = ''; ensureInit(); } }
    else if (a === 'kpim-retry') { K.initErr = ''; K.init = null; renderView(); }
    else if (a === 'kpim-adm-reload') loadAdmin();
    else if (a === 'kpim-csv') csv();
    else if (a === 'kpim-view') viewRow(el.dataset.id);
    else if (a === 'kpim-edit') editRow(el.dataset.id);
    else if (a === 'kpim-edit-save') saveEdit(el.dataset.id, el);
    else if (a === 'kpim-delete') delRow(el.dataset.id);
  }, true);
  document.addEventListener('change', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-kpim-change]') : null;
    if (!el) return;
    const f = el.dataset.kpimChange;
    if (f === 'month') { K.msg = null; loadMonth(el.value); }
    else if (f.indexOf('adm-') === 0) { K.adm[f.slice(4)] = el.value; renderView(); }
  }, true);
  document.addEventListener('input', e => {
    if (e.target && e.target.matches && e.target.matches('[data-kpim-search]')) { K.adm.q = e.target.value; applySearch(); }
    else if (e.target && e.target.closest && e.target.closest('#kpimForm')) captureDraft();   /* keep typing even if the person leaves the page */
  }, true);
  /* after any redraw of the admin tab, keep the search filter applied */
  const mo = new MutationObserver(() => { if (K.adm.q && $('.kpim-adm')) applySearch(); });
  if (document.getElementById('view')) mo.observe(document.getElementById('view'), { childList: true });

  Object.assign(K, { renderPage, renderAdmin, call, loadAdmin });
  if (typeof buildNav === 'function' && document.getElementById('nav') && document.getElementById('nav').children.length) buildNav();
})();
