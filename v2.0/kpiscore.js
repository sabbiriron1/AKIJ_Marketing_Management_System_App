/* ============================================================================
   KPI scorecard: section, team and CBDO KPI scores, and the Excel reports.

   How a score is worked out (the KPI report format):
     achievement of a KPI = achieved ÷ target (target ÷ achieved when lower is better), never above 100%
     score of a KPI       = achievement × weight
     KPI score of a person = the sum of their KPIs' scores (a KPI not reported counts as 0)
     section score        = the average KPI score of its people
     category, team       = section and category scores × their weights
     CBDO KPI score       = each CBDO KPI's achievement, filled in from the employees' KPIs, × its weight

   Nothing is typed here: achievements come from people's own reports, targets from the target list. The weights and
   the CBDO's KPIs are in the database (kpi_score_setup), read only by the people who see every KPI.
   Once approved, KPI achievement gives up to 25 points of effectiveness in the MMS score (perfLive in index.html).
   ============================================================================ */
(function () {
  'use strict';
  const S = { month: '', fn: '', busy: false, err: '', raw: null, setup: null, making: false };
  const K = () => window.KPIM;
  const allowed = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !isGuest() && seesAll();
  /* the report's tab for each team */
  const TABS = { brand: 'Brand & Portfolio Management', digital: 'Digital Management', ooh: 'OOH & Activation', pr: 'Media & PR Management', creative: 'Creative Management',
    motion: 'Motion & Cinematography', bd: 'Networking_Partnerships', sp: 'Strategic Planning & Analysis', crm: 'CEC_Call_Center' };
  const TOP = 'CBDO_Top Sheet_Consolidated', TRACK = 'CBDO_KPI & Tracking';
  const num = v => v == null || v === '' || isNaN(+v) ? null : +v;
  const isPct = u => /%/.test(String(u || ''));
  const avg = l => l.length ? l.reduce((a, v) => a + v, 0) / l.length : null;
  const sum = l => l.reduce((a, v) => a + v, 0);
  const isMin = d => String(d || '').toLowerCase() === 'min';

  /* ---------- the calculation ---------- */
  /* achievement of one KPI, 0 to 1; null when it cannot be measured */
  function achOf(dir, target, ach) {
    const t = num(target), a = num(ach);
    if (t == null || a == null) return null;
    if (isMin(dir)) return a === 0 ? null : Math.min(1, t / a);
    return t === 0 ? null : Math.min(1, a / t);
  }
  /* one person's KPIs for a month. A KPI belongs to the month when it is reported, has a target then, or the month is still open. */
  function personOf(e, raw, month) {
    const M = K().M, reps = {}, open = month >= K().openMonth(), kpis = [];
    (raw.repBy[e.enroll] || []).forEach(r => { if (M.ym(r.month) === month) reps[r.code] = r; });
    const seen = {}, line = (d, r) => {
      const tg = raw.targets[e.enroll + '|' + d.code] || {}, target = r ? num(r.target) : num(tg[month]), ach = r ? num(r.achievement) : null;
      const weight = num(r && r.weight != null ? r.weight : d.weight) || 0, dir = (r && r.direction) || d.direction, p = achOf(dir, target, ach);
      seen[d.code] = 1;
      kpis.push({ code: d.code, d, r, dir, uom: (r && r.uom) || d.uom || '', weight, target, ach, p, score: p == null ? 0 : p * weight, reported: !!r && ach != null, next: [1, 2, 3].map(n => num(tg[M.add(month, n)])) });
    };
    (raw.defBy[e.enroll] || []).forEach(d => { const r = reps[d.code], t = (raw.targets[e.enroll + '|' + d.code] || {})[month]; if (r || num(t) != null || open) line(d, r); });
    Object.keys(reps).forEach(c => { if (!seen[c]) { const r = reps[c]; line({ code: c, name: r.kpi_name, weight: r.weight, direction: r.direction, uom: r.uom, is_revenue: !!r.auto }, r); } });   /* reported, then taken off the list */
    const done = kpis.filter(k => k.reported).length;
    return { enroll: e.enroll, name: e.name, desig: e.designation || '', fn: e.function_key, kpis, done, total: kpis.length, score: done ? Math.min(1, sum(kpis.map(k => k.score))) : null };
  }
  /* weights of the ones that have people, brought back to 100% */
  function share(list) { const t = sum(list.map(x => +x.weight || 0)); return list.map(x => t ? (+x.weight || 0) / t : 0); }
  function teamOf(raw, setup, month) {
    const people = raw.people.map(e => personOf(e, raw, month)).filter(p => p.total);
    const cats = (setup.categories || []).map(c => ({ name: c.name, weight: c.weight, sections: c.sections.map(s => {
      const ps = people.filter(p => p.fn === s.fn);
      return { fn: s.fn, label: s.label, weight: s.weight, tab: TABS[s.fn] || s.label, people: ps, done: ps.filter(p => p.done === p.total).length, score: avg(ps.map(p => p.score || 0)) };
    }).filter(s => s.people.length) })).filter(c => c.sections.length);
    cats.forEach(c => { const w = share(c.sections); c.sections.forEach((s, i) => { s.weight = w[i]; s.part = s.score * w[i]; }); c.score = sum(c.sections.map(s => s.part)); });
    const cw = share(cats); cats.forEach((c, i) => { c.weight = cw[i]; c.part = c.score * cw[i]; });
    const inTeam = [].concat(...cats.map(c => [].concat(...c.sections.map(s => s.people)))), started = inTeam.some(p => p.done);
    return { month, cats, people: inTeam, sections: [].concat(...cats.map(c => c.sections)), started, score: started ? sum(cats.map(c => c.part)) : null,
      done: inTeam.filter(p => p.done === p.total).length, outside: people.filter(p => inTeam.indexOf(p) === -1) };
  }
  /* the employee KPIs that fill in one CBDO KPI */
  function sourcesOf(c, team) {
    const f = c.from || {}, out = [];
    if (f.kind === 'team') return out;
    team.people.forEach(p => p.kpis.forEach(k => {
      if (f.fns && f.fns.indexOf(p.fn) === -1) return;
      const nm = String(k.d.name || '').toLowerCase();
      if (f.kind === 'revenue' ? k.d.is_revenue : !k.d.is_revenue && (f.has || []).some(h => nm.indexOf(String(h).toLowerCase()) !== -1)) out.push({ p, k });
    }));
    return out;
  }
  function cbdoOf(raw, setup, month) {
    const months = fyMonths(setup, month), teams = {};
    months.forEach(m => { if (m <= month) teams[m] = teamOf(raw, setup, m); });
    const kpis = (setup.cbdo || []).map(c => {
      const target = num(c.target) || 1, by = {};
      Object.keys(teams).forEach(m => {
        const t = teams[m]; let a = null, src = [];
        if ((c.from || {}).kind === 'team') a = t.score;
        else { src = sourcesOf(c, t); if (src.some(x => x.k.reported)) a = avg(src.map(x => x.k.p || 0)); }
        by[m] = { actual: a, ach: a == null ? null : Math.min(1, a / target), src };
      });
      const got = Object.keys(by).map(m => by[m].ach).filter(v => v != null), ytd = avg(got), now = by[month];
      return { c, weight: +c.weight || 0, target, by, now, ytd, score: ytd == null ? null : ytd * (+c.weight || 0) * 100, mscore: now.ach == null ? null : now.ach * (+c.weight || 0) * 100 };
    });
    const tot = f => { const l = kpis.map(f).filter(v => v != null); return l.length ? sum(l) : null; };
    return { month, months, team: teams[month], kpis, total: tot(k => k.score), mtotal: tot(k => k.mscore) };
  }
  function fyMonths(setup, month) {
    const M = K().M, s = Math.min(12, Math.max(1, +setup.fy_start || 7)), y = +month.slice(0, 4) - (+month.slice(5, 7) < s ? 1 : 0), first = y + '-' + String(s).padStart(2, '0');
    return Array.from({ length: 12 }, (_, i) => M.add(first, i));
  }
  const fyName = setup => { const m = fyMonths(setup, S.month || K().openMonth()); return 'FY' + m[0].slice(0, 4) + (m[11].slice(0, 4) !== m[0].slice(0, 4) ? '-' + m[11].slice(2, 4) : ''); };
  const track = v => v == null ? 'Awaiting Data' : v >= 0.8 - 1e-9 ? 'On Track' : v >= 0.5 - 1e-9 ? 'Watch' : 'Off Track';
  const TTONE = { 'On Track': 'success', Watch: 'warning', 'Off Track': 'danger', 'Awaiting Data': 'neutral' };
  const overall = v => v == null ? 'Awaiting Data' : v >= 90 - 1e-6 ? 'On Track' : v >= 70 - 1e-6 ? 'Watch' : 'Off Track';
  const kband = v => { const b = v == null ? '' : K().scoreBand(v)[0]; return b ? { Excellent: '🟢 ', Acceptable: '🟡 ', Risk: '🔴 ', Critical: '🚨 ' }[b] + b : ''; };
  const rband = v => !v ? '' : v >= 0.85 - 1e-6 ? '🟢 Excellent' : v >= 0.6 - 1e-6 ? '🟡 Acceptable' : v >= 0.5 - 1e-6 ? '🔴 Risk' : '🚨 Critical';
  const init = v => { const b = v == null ? '' : K().scoreBand(v)[0]; return b ? { Excellent: 'Reward', Acceptable: 'Appreciate', Risk: 'Nurture', Critical: 'Warning' }[b] : ''; };

  /* ---------- reading ---------- */
  function rawOf(defs, targets, reps, people) {
    const g = l => { const o = {}; l.forEach(x => { (o[x.enroll] = o[x.enroll] || []).push(x); }); return o; };
    return { defBy: g(defs), repBy: g(reps), targets, people, months: [...new Set(reps.map(r => K().M.ym(r.month)))] };
  }
  async function readAll() {
    const M = K().M; await K().cfgReady();
    const [defs, tg, reps, st] = await Promise.all([M.defs(''), M.targets(''), M.reports(''), cloud.sb.from('kpi_score_setup').select('data').eq('id', 1).limit(1)]);
    const people = cloud.roster.filter(e => e.active !== false && String(e.enroll).indexOf('guest:') !== 0);
    S.setup = !st.error && st.data && st.data[0] && st.data[0].data && (st.data[0].data.categories || []).length ? st.data[0].data : null;
    S.raw = rawOf(defs, tg, reps, people);
    S.left = Object.keys(S.raw.defBy).filter(e => !people.some(p => p.enroll === e)).map(e => S.raw.defBy[e][0].emp_name);
    if (!S.month) S.month = K().openMonth();
  }
  function load() {
    if (S.busy) return; S.busy = true; S.err = '';
    if (ui.view === 'kpi') renderView();
    readAll().catch(e => { S.err = e.message || 'Could not load the KPIs.'; }).finally(() => { S.busy = false; if (ui.view === 'kpi') renderView(); });
  }
  function monthList() {
    const M = K().M, o = K().openMonth(), first = K().cfg.firstMonth || M.add(o, -5), out = [];
    for (let m = o, i = 0; m >= first && i < 12; m = M.add(m, -1), i++) out.push(m);
    (S.raw ? S.raw.months : []).concat(S.month || []).forEach(m => { if (out.indexOf(m) === -1) out.push(m); });
    return out.sort().reverse();
  }

  /* ---------- the page: Marketing Team KPI ---------- */
  const NOSETUP = 'The KPI weights are not in the MMS yet. The System Admin runs the KPI score SQL in Supabase once, then this page fills in by itself.';
  function render() {
    const { errBox, loadingBox, mLabel, pctTxt, scoreBand } = K();
    if (S.err) return errBox(S.err, 'kpiscore-reload');
    if (!S.raw) { if (!S.busy) setTimeout(load, 0); return loadingBox('Working out the KPI scores…'); }
    if (!S.setup) return emptyState('target', 'KPI weights not set up', NOSETUP);
    const x = cbdoOf(S.raw, S.setup, S.month), t = x.team, n = t.people.length, closed = S.month < K().openMonth(), full = n > 0 && t.done === n;
    const b = v => v == null ? '—' : '<b>' + pctTxt(v) + '</b>', bd = v => { if (v == null) return badge('Awaiting data', 'neutral'); const q = scoreBand(v); return badge(q[0], q[1]); };
    const state = full ? ['ok', 'check', '<b>Final.</b> Every KPI of all ' + n + ' people is filled in, so the team score is complete.']
      : closed ? ['warn', 'alert', '<b>Month closed.</b> ' + t.done + ' of ' + n + ' people filled in every KPI. A KPI not reported counts as 0.']
      : ['warn', 'activity', '<b>Provisional: ' + t.done + ' of ' + n + ' people have filled in every KPI.</b> The scores fill in by themselves from the employees\' reports and become final when everyone is done. Until then a KPI not reported counts as 0.'];
    const noTarget = [].concat(...t.people.map(p => p.kpis.filter(k => k.target == null).map(k => p.name + ' (' + k.code + ')')));
    const list = t.people.filter(p => !S.fn || p.fn === S.fn).sort((p, q) => (q.score || 0) - (p.score || 0) || p.name.localeCompare(q.name));
    return `<div class="toolbar mt-16">
        <select class="input filter-select" data-kpiscore="month" aria-label="Month">${monthList().map(m => `<option value="${m}"${m === S.month ? ' selected' : ''}>${esc(mLabel(m))}</option>`).join('')}</select>
        <div class="toolbar-spacer"></div>
        <button type="button" class="btn sm" data-action="kpiscore-reload">${icon('activity', 14)}<span>Refresh</span></button>
        ${teamButton(S.month)}
      </div>
      <div class="callout${state[0] === 'ok' ? ' kpim-ok' : ''}">${icon(state[1], 18)}<div>${state[2]}</div></div>
      <div class="stat-grid">
        ${statCard('Final team KPI score', pctTxt(t.score), rband(t.score).replace(/^\S+ /, '') || 'Awaiting data')}
        ${statCard('People complete', t.done + ' of ' + n, 'every KPI of the month reported')}
      </div>
      <div class="card mt-16"><div class="kpim-h"><h3>Section scores</h3></div><p class="kpim-note">A section's score is the average KPI score of its people. Sections roll up to their category, and categories to the team score.</p>
        <div class="table-wrap flat"><table class="data-table"><thead><tr><th>Category</th><th>Section</th><th class="num">People complete</th><th class="num">Section score</th><th class="num">Weight in category</th><th class="num">Weighted score</th><th>Status</th></tr></thead><tbody>
        ${t.cats.map(c => c.sections.map((s, i) => `<tr><td>${i ? '' : esc(c.name)}</td><td>${esc(s.label)}</td><td class="num">${s.done} of ${s.people.length}</td><td class="num">${b(s.score)}</td><td class="num">${pctTxt(s.weight)}</td><td class="num">${pctTxt(s.part)}</td><td>${bd(s.score)}</td></tr>`).join('')
          + `<tr class="kpim-pend"><td colspan="3"><b>${esc(c.name)}: ${pctTxt(c.weight)} of the team score</b></td><td class="num">${b(c.score)}</td><td></td><td class="num"><b>${pctTxt(c.part)}</b></td><td>${bd(c.score)}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card mt-16"><div class="kpim-h"><h3>KPI score of each person</h3><span class="kpim-muted">Click a person to see their submission.</span>
          <select class="input filter-select" data-kpiscore="fn" aria-label="Section"><option value="">All sections</option>${t.sections.map(s => `<option value="${s.fn}"${s.fn === S.fn ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select></div>
        <div class="table-wrap flat"><table class="data-table"><thead><tr><th>Person</th><th>Section</th><th class="num">KPIs reported</th><th class="num">KPI score</th><th>Status</th></tr></thead><tbody>
        ${list.map(p => `<tr class="ks-row" data-action="kpiscore-person" data-enroll="${esc(p.enroll)}" title="Open the KPI submission"><td><button type="button" class="ks-name" aria-label="Open the KPI submission of ${esc(p.name)}">${esc(p.name)}</button><br><small class="kpim-muted">${esc(p.enroll)}${p.desig ? ' · ' + esc(p.desig) : ''}</small></td><td>${esc((t.sections.find(s => s.fn === p.fn) || {}).label || '')}</td><td class="num">${p.done} of ${p.total}</td><td class="num">${b(p.score)}</td><td>${p.score == null ? badge('Not reported', 'neutral') : bd(p.score)}${p.done && p.done < p.total ? ' ' + badge('Not complete', 'warning') : ''}</td></tr>`).join('')}</tbody></table></div></div>
      ${noTarget.length || t.outside.length || S.left.length ? `<div class="callout mt-16">${icon('alert', 18)}<div>${noTarget.length ? '<b>No target for ' + esc(mLabel(S.month)) + ':</b> ' + esc(noTarget.join(', ')) + '. These count as 0 until the System Admin sets the target.<br>' : ''}${t.outside.length ? '<b>Not in a section:</b> ' + esc(t.outside.map(p => p.name).join(', ')) + '.<br>' : ''}${S.left.length ? '<b>Has KPIs but is not on the team list, so left out:</b> ' + esc(S.left.join(', ')) + '.' : ''}</div></div>` : ''}`;
  }
  /* ---------- one person's KPI report, read only, in the order and layout of the form they fill in ---------- */
  function openPerson(enroll) {
    const e = S.raw && S.raw.people.find(p => p.enroll === enroll); if (!e) return;
    const month = S.month, p = personOf(e, S.raw, month), show = appr => {
      const last = p.kpis.map(k => k.r && !k.r.auto ? k.r.submitted_at : '').filter(Boolean).sort().pop();
      $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal lg ks-modal" data-ks="${esc(p.enroll)}" role="dialog" aria-modal="true" aria-labelledby="ksTitle">
        <div class="modal-head"><div><h2 id="ksTitle">${esc(p.name)}</h2><p>${esc([p.desig, 'Enroll ' + p.enroll, K().mLabel(month)].filter(Boolean).join(' · '))}</p></div>
          <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
        <div class="modal-body"><div class="kpim-pills ks-sum"><span class="kpim-pill wt">Total KPI score: <b>${K().pctTxt(p.score)}</b></span><span class="kpim-pill">KPIs submitted: <b>${p.done} of ${p.total}</b></span>${last ? `<span class="kpim-pill">Last submitted: <b>${esc(K().M.stamp(last))}</b></span>` : ''}</div>
          ${p.kpis.map(k => personCard(k, month, appr[k.code])).join('')}</div>
        <div class="modal-foot"><button type="button" class="btn" data-action="close-modal">Close</button></div></div></div>`;
      document.body.classList.add('modal-open');
    };
    show({}); const b = $('.ks-modal .icon-btn'); if (b) b.focus();
    cloud.sb.from('kpi_approvals').select('*').eq('enroll', enroll).eq('month', month + '-01').then(r => {
      const box = $('.ks-modal[data-ks="' + enroll + '"] .modal-body'); if (r.error || !(r.data || []).length || !box) return;   /* closed, or another person opened meanwhile */
      const y = box.scrollTop, by = {}; r.data.forEach(a => { by[a.kpi_code] = a; }); show(by); $('.ks-modal .modal-body').scrollTop = y;
    }, () => {});
  }
  function personCard(k, month, a) {
    const { M, pctTxt, unitTxt, mLabel } = K(), r = k.r, d = k.d, val = v => { const t = M.show(v, k.uom); return t === '' ? '—' : esc(t) + unitTxt(k.uom); };
    const st = { submitted: ['Awaiting approval', 'warning'], revision: ['Revision requested', 'danger'], approved: ['Approved', 'success'], locked: ['Locked', 'neutral'] }[a && a.status];
    const acts = r && Array.isArray(r.acts) ? r.acts : [], auto = r && r.auto;
    return `<div class="card kpim-card"><div class="kpim-h"><h3>${esc(k.code)} — ${esc(d.name || '')}</h3>${auto ? badge('Filled automatically', 'info') : k.reported ? badge('Submitted', 'success') : badge('Not submitted', 'neutral')}${st ? badge(st[0], st[1]) : ''}</div>
      ${a && a.decision_note ? `<div class="callout">${icon('alert', 16)}<div><b>${esc(a.decided_by ? nameOfEnroll(a.decided_by) : 'Supervisor')}:</b> ${esc(a.decision_note)}</div></div>` : ''}
      <div class="kpim-meta">UoM: <b>${esc(k.uom || '—')}</b>${d.frequency ? ' · Frequency: ' + esc(d.frequency) : ''} · Better when: ${isMin(k.dir) ? 'lower' : 'higher'}</div>
      <div class="kpim-pills"><span class="kpim-pill">Target ${esc(mLabel(month))}: <b>${k.target == null ? 'not set' : val(k.target)}</b></span><span class="kpim-pill">Weight: <b>${pctTxt(k.weight)}</b></span>
        <span class="kpim-pill">Achievement: <b>${val(k.ach)}</b></span><span class="kpim-pill wt">KPI score: <b>${k.reported ? pctTxt(k.score) : '—'}</b> of ${pctTxt(k.weight)}${k.p == null ? '' : ' <small>(' + pctTxt(k.p) + ' achieved)</small>'}</span></div>
      ${d.target_def || d.description || d.how_measured ? `<details class="kpim-det"><summary>Target definition &amp; KPI description</summary>${d.target_def ? `<p><b>Target:</b> ${esc(d.target_def)}</p>` : ''}${d.description ? `<p><b>Description:</b> ${esc(d.description)}</p>` : ''}${d.how_measured ? `<p><b>How it is measured:</b> ${esc(d.how_measured)}</p>` : ''}</details>` : ''}
      ${!r ? '' : `${r.remarks ? `<p class="kpim-note">${esc(r.remarks)}</p>` : ''}<div class="kpim-sec">Activities &amp; evidence – ${esc(mLabel(month))}</div>
      ${acts.length ? `<div class="table-wrap flat"><table class="data-table"><thead><tr><th>#</th><th>Date</th><th>Activity done</th><th>Evidence link</th></tr></thead><tbody>${acts.map((x, i) => `<tr><td>${i + 1}</td><td>${auto ? '—' : esc(M.dateLabel(x))}</td><td class="ks-wrap">${esc(x.act || '')}</td><td class="ks-wrap">${x.evid ? linkify(x.evid) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="kpim-note">No activity was written.</p>'}
      ${auto ? '' : `<div class="kpim-sec">Planned achievement – next 3 months</div><div class="kpim-pills">${[1, 2, 3].map(n => `<span class="kpim-pill">${esc(M.label(M.add(month, n)))}: <b>${val(r['plan' + n])}</b>${k.next[n - 1] == null ? '' : ' <small>target ' + val(k.next[n - 1]) + '</small>'}</span>`).join('')}</div>`}`}</div>`;
  }
  const css = document.createElement('style');
  css.textContent = `.ks-row{cursor:pointer}.ks-row:hover td{background:var(--surface-2,rgba(37,99,235,.06))}.ks-name{border:0;background:none;padding:0;font:inherit;font-weight:700;color:var(--primary);cursor:pointer;text-align:left}.ks-name:hover{text-decoration:underline}.modal.ks-modal{width:min(980px,100%)}.ks-modal .kpim-card{margin-top:14px}.ks-wrap{overflow-wrap:anywhere;white-space:normal}.ks-modal small{color:var(--text-2)}`;
  document.head.appendChild(css);
  /* the CBDO's KPIs as the employees' reports show them: a comparison on the CBDO's KPI tab */
  function cbdoFromTeam(month) {
    const { errBox, loadingBox, pctTxt } = K();
    if (S.err) return errBox(S.err, 'kpiscore-reload');
    if (!S.raw) { if (!S.busy) setTimeout(load, 0); return loadingBox('Working out the figures…'); }
    if (!S.setup) return '<p class="kpim-note">' + NOSETUP + '</p>';
    const x = cbdoOf(S.raw, S.setup, month), one = v => v == null ? '—' : v.toFixed(1);
    const src = k => (k.c.from || {}).kind === 'team' ? 'Final team KPI score' : !k.now.src.length ? 'No employee KPI matches yet'
      : k.now.src.length + ' KPI' + (k.now.src.length > 1 ? 's' : '') + ' of ' + new Set(k.now.src.map(q => q.p.enroll)).size + ' people · ' + k.now.src.filter(q => q.k.reported).length + ' reported';
    return `<div class="table-wrap flat"><table class="data-table"><thead><tr><th>KPI</th><th>Perspective</th><th class="num">Weight</th><th class="num">Target</th><th class="num">Actual</th><th class="num">Achievement</th><th class="num">Score</th><th class="num">YTD score</th><th>Status</th><th>Filled from</th></tr></thead><tbody>
        ${x.kpis.map(k => `<tr><td><b>${esc(k.c.code)}</b> ${esc(k.c.name)}</td><td>${esc(k.c.perspective || '')}</td><td class="num">${pctTxt(k.weight)}</td><td class="num">${pctTxt(k.target)}</td><td class="num">${pctTxt(k.now.actual)}</td><td class="num">${pctTxt(k.now.ach)}</td><td class="num">${k.mscore == null ? '—' : '<b>' + one(k.mscore) + '</b>'}</td><td class="num">${one(k.score)}</td><td>${badge(track(k.now.ach), TTONE[track(k.now.ach)])}</td><td><small class="kpim-muted">${esc(src(k))}</small></td></tr>`).join('')}
        <tr><td colspan="2"><b>Total</b></td><td class="num"><b>${pctTxt(sum(x.kpis.map(k => k.weight)))}</b></td><td colspan="3"></td><td class="num"><b>${one(x.mtotal)}</b></td><td class="num"><b>${one(x.total)}</b></td><td colspan="2"></td></tr></tbody></table></div>`;
  }
  /* the CBDO's own KPI score, beside their MMS score: from the CBDO's KPI tab, or from the team until that is set up */
  function cbdoCard(month) {
    if (!allowed() || cloud.me.function_key !== 'cbdo' || S.err) return '';
    const own = window.CBDOKPI ? window.CBDOKPI.card(month) : null; if (own != null) return own;
    if (!S.raw) { if (!S.busy) setTimeout(load, 0); return statCard('KPI score', '…', 'Working out'); }
    if (!S.setup) return '';
    const v = cbdoOf(S.raw, S.setup, month).mtotal; return statCard('KPI score', v == null ? '—' : v.toFixed(1) + ' / 100', 'Separate score · filled in from the team');
  }
  const btn = (act, month, label) => `<button type="button" class="btn sm primary" data-action="${act}" data-month="${esc(month)}"${S.making ? ' disabled' : ''}>${icon('download', 14)}<span>${label}</span></button>`;
  const teamButton = m => allowed() ? btn('kpiscore-xlsx', m && m !== 'all' ? m : K().openMonth(), 'Download Excel report') : '';
  const ownButton = m => m ? btn('kpiscore-own', m, 'Download my KPIs (Excel)') : '';

  /* ---------- Excel file writer: only what these reports need, with styles and live formulas ---------- */
  const X = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?:[^\ud800-\udbff]|^)[\udc00-\udfff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const L = n => { let s = ''; while (n) { s = String.fromCharCode(65 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; };
  const Q = n => "'" + n.replace(/'/g, "''") + "'!";
  function Book() {
    const fonts = [], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], xfs = [], nfs = [], sheets = [];
    const at = (l, v) => { let i = l.indexOf(v); if (i < 0) i = l.push(v) - 1; return i; };
    function style(s) {
      s = s || {};
      const f = at(fonts, `<font>${s.b ? '<b/>' : ''}<sz val="${s.sz || 10}"/><color rgb="FF${s.c || '000000'}"/><name val="${s.fn || 'Calibri'}"/><family val="2"/></font>`);
      const g = s.bg ? at(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.bg}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      const n = !s.nf ? 0 : 164 + at(nfs, s.nf);
      return at(xfs, `<xf numFmtId="${n}" fontId="${f}" fillId="${g}" borderId="${s.bd ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment${s.h ? ` horizontal="${s.h}"` : ''} vertical="center"${s.w ? ' wrapText="1"' : ''}/></xf>`);
    }
    style({});
    function sheet(name, o) {
      const w = Object.assign({ name, rows: {}, merges: [], heights: {}, links: [], cols: [], grid: true }, o);
      /* v: value; f: formula (v is then its value, kept so that previews show it before Excel recalculates) */
      w.set = (r, c, v, s, f) => { (w.rows[r] = w.rows[r] || {})[c] = { v, s: style(s), f }; };
      w.merge = (r1, c1, r2, c2, s) => { for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (!(w.rows[r] || {})[c]) w.set(r, c, null, s); w.merges.push(L(c1) + r1 + ':' + L(c2) + r2); };
      sheets.push(w); return w;
    }
    const cell = (r, c, k) => { const a = `<c r="${L(c)}${r}" s="${k.s}"`, f = k.f ? `<f>${X(k.f)}</f>` : '', v = k.v;
      if (v == null || v === '') return k.f ? `${a} t="str">${f}<v></v></c>` : a + '/>';
      if (typeof v === 'number') return `${a}>${f}<v>${v}</v></c>`;
      return k.f ? `${a} t="str">${f}<v>${X(v)}</v></c>` : `${a} t="inlineStr"><is><t xml:space="preserve">${X(String(v).slice(0, 32000))}</t></is></c>`; };
    const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', rels = l => HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${l.map(x => `<Relationship Id="${x[0]}" Type="${REL}/${x[1]}" Target="${X(x[2])}"${x[3] ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
    function chartXml(ch, sh) {
      const ref = a => X(Q(sh) + a), pt = (l, t) => l.map((v, i) => v == null || v === '' ? '' : `<c:pt idx="${i}"><c:v>${t ? X(v) : v}</c:v></c:pt>`).join('');
      const tx = (t, z) => `<c:tx><c:rich><a:bodyPr/><a:p><a:pPr><a:defRPr sz="${z}" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="${z}" b="1"/><a:t>${X(t)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/>`;
      return HEAD + `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}"><c:roundedCorners val="0"/><c:chart><c:title>${tx(ch.title, 1200)}</c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>${ref(ch.name)}</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${X(ch.label)}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:spPr><a:solidFill><a:srgbClr val="156082"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/><c:dLbls><c:numFmt formatCode="0%" sourceLinked="0"/><c:spPr><a:noFill/></c:spPr><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls><c:cat><c:strRef><c:f>${ref(ch.cat)}</c:f><c:strCache><c:ptCount val="${ch.cats.length}"/>${pt(ch.cats, 1)}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>${ref(ch.val)}</c:f><c:numCache><c:formatCode>0%</c:formatCode><c:ptCount val="${ch.vals.length}"/>${pt(ch.vals)}</c:numCache></c:numRef></c:val></c:ser><c:gapWidth val="80"/><c:axId val="111"/><c:axId val="112"/></c:barChart><c:catAx><c:axId val="111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="112"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="112"/><c:scaling><c:orientation val="minMax"/><c:max val="1"/><c:min val="0"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E1E6EB"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="0%" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="111"/><c:crosses val="autoZero"/></c:valAx></c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
    }
    function blob(order) {
      const list = order ? sheets.slice().sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)) : sheets, files = [], types = []; let nCh = 0;
      list.forEach((w, i) => {
        const rows = Object.keys(w.rows).map(Number).sort((a, b) => a - b), rl = [], maxC = Math.max(1, ...rows.map(r => Math.max(...Object.keys(w.rows[r]).map(Number))));
        w.links.forEach((l, j) => rl.push(['rId' + (j + 1), 'hyperlink', l[1], 1]));
        if (w.chart) { nCh++; rl.push(['rIdD', 'drawing', '../drawings/drawing' + nCh + '.xml']); }
        files.push([`xl/worksheets/sheet${i + 1}.xml`, HEAD + `<worksheet ${NS}><sheetPr>${w.color ? `<tabColor rgb="FF${w.color}"/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${L(maxC)}${rows[rows.length - 1] || 1}"/><sheetViews><sheetView${w.grid ? '' : ' showGridLines="0"'}${i ? '' : ' tabSelected="1"'} workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
          + (w.cols.length ? `<cols>${w.cols.map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${c}" customWidth="1"/>`).join('')}</cols>` : '')
          + `<sheetData>${rows.map(r => `<row r="${r}"${w.heights[r] ? ` ht="${w.heights[r]}" customHeight="1"` : ''}>${Object.keys(w.rows[r]).map(Number).sort((a, b) => a - b).map(c => cell(r, c, w.rows[r][c])).join('')}</row>`).join('')}</sheetData>`
          + (w.merges.length ? `<mergeCells count="${w.merges.length}">${w.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '')
          + (w.links.length ? `<hyperlinks>${w.links.map((l, j) => `<hyperlink ref="${l[0]}" r:id="rId${j + 1}"/>`).join('')}</hyperlinks>` : '')
          + '<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/>' + (w.chart ? '<drawing r:id="rIdD"/>' : '') + '</worksheet>']);
        types.push([`/xl/worksheets/sheet${i + 1}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']);
        if (rl.length) files.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, rels(rl)]);
        if (w.chart) {
          const p = w.chart.at, mk = (t, c, r) => `<xdr:${t}><xdr:col>${c}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${t}>`;
          files.push([`xl/drawings/drawing${nCh}.xml`, HEAD + `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:twoCellAnchor>${mk('from', p[0], p[1])}${mk('to', p[2], p[3])}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="KPI chart"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${REL}" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`],
            [`xl/drawings/_rels/drawing${nCh}.xml.rels`, rels([['rId1', 'chart', '../charts/chart' + nCh + '.xml']])], [`xl/charts/chart${nCh}.xml`, chartXml(w.chart, w.name)]);
          types.push([`/xl/drawings/drawing${nCh}.xml`, 'application/vnd.openxmlformats-officedocument.drawing+xml'], [`/xl/charts/chart${nCh}.xml`, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml']);
        }
      });
      const side = ['left', 'right', 'top', 'bottom'].map(d => `<${d} style="thin"><color rgb="FFBFBFBF"/></${d}>`).join('');
      files.push(['xl/styles.xml', HEAD + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${nfs.length ? `<numFmts count="${nfs.length}">${nfs.map((n, i) => `<numFmt numFmtId="${164 + i}" formatCode="${X(n)}"/>`).join('')}</numFmts>` : ''}<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${side}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
        ['xl/workbook.xml', HEAD + `<workbook ${NS}><bookViews><workbookView activeTab="0"/></bookViews><sheets>${list.map((w, i) => `<sheet name="${X(w.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
        ['xl/_rels/workbook.xml.rels', rels(list.map((w, i) => ['rId' + (i + 1), 'worksheet', `worksheets/sheet${i + 1}.xml`]).concat([['rIdS', 'styles', 'styles.xml']]))],
        ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']])]);
      types.push(['/xl/styles.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml'], ['/xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml']);
      files.unshift(['[Content_Types].xml', HEAD + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(t => `<Override PartName="${t[0]}" ContentType="${t[1]}"/>`).join('')}</Types>`]);
      return zip(files);
    }
    return { sheet, blob };
  }
  function zip(files, type) {   /* a file is text or bytes */
    const T = zip.t || (zip.t = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }));
    const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
    const head = (sig, l) => { const b = new DataView(new ArrayBuffer(l.reduce((a, x) => a + x[0], 4))); let p = 4; b.setUint32(0, sig, true); l.forEach(([z, v]) => { z === 2 ? b.setUint16(p, v, true) : b.setUint32(p, v, true); p += z; }); return new Uint8Array(b.buffer); };
    files.forEach(([name, text]) => {
      const n = enc.encode(name), d = typeof text === 'string' ? enc.encode(text) : text; let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = T[(c ^ d[i]) & 255] ^ (c >>> 8); c = (c ^ 0xFFFFFFFF) >>> 0;
      const base = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x5C21], [4, c], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
      parts.push(head(0x04034b50, base), n, d); dir.push(head(0x02014b50, [[2, 20]].concat(base, [[2, 0], [2, 0], [2, 0], [4, 0], [4, off]])), n); off += 30 + n.length + d.length;
    });
    const len = dir.reduce((a, x) => a + x.length, 0);
    return new Blob(parts.concat(dir, [head(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, len], [4, off], [2, 0]])]), { type: type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function saveFile(b, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' '); document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }

  /* ---------- the report's sheets ---------- */
  const sh = m => K().M.label(m).slice(0, 3), P = '0.00%';
  const HD = { b: 1, sz: 10, bg: 'CCCCCC', h: 'center', w: 1, bd: 1 }, CC = { h: 'center', bd: 1 }, TX = { bd: 1, w: 1 }, BLUE = { b: 1, sz: 14, bg: '4A86E8', c: 'FFFFFF', h: 'center', bd: 1 }, TOT = { b: 1, sz: 11, bg: 'D9EAF7', bd: 1, h: 'center' };
  const heads = m => { const M = K().M; return ['SL#', 'Employee name', 'Enroll ID', 'Designation', 'Category', 'BSC Perspective', 'KPI Charter', 'KPI Name', 'Data Source', 'SRF', 'UOM', 'Weightage', 'Target Defination', 'Target- ' + sh(m), 'Act. ' + sh(m), 'Achievement', 'Score', 'KPI Status', 'Initiative', 'Root Cause', 'Action Plan']
    .concat([1, 2, 3].map(n => 'Target- ' + sh(M.add(m, n))), ['Objective', 'Evidence Data link', 'KPI Driver']); };
  const WIDTHS = [6, 24, 12, 22, 26, 17, 32, 46, 46, 11, 14, 11, 30, 12, 12, 12.5, 10, 15, 13, 24, 24, 12, 12, 12, 46, 46, 40];
  const bandF = a => `IF(${a}="","",IF(ROUND(${a},6)>=0.95,"🟢 Excellent",IF(ROUND(${a},6)>=0.8,"🟡 Acceptable",IF(ROUND(${a},6)>=0.6,"🔴 Risk","🚨 Critical"))))`;
  const initF = a => `IF(${a}="","",IF(ROUND(${a},6)>=0.95,"Reward",IF(ROUND(${a},6)>=0.8,"Appreciate",IF(ROUND(${a},6)>=0.6,"Nurture","Warning"))))`;
  /* one section: its summary (when it has more people), then a block for each person. refs gets each KPI's cell. Returns the cell with the section score. */
  function sectionSheet(book, tab, label, people, month, refs) {
    const { mLabel } = K();
    const w = book.sheet(tab, { cols: WIDTHS }), H = heads(month), many = people.length > 1, N = people.length;
    w.set(1, 1, 'Section KPI: ' + label + ' | ' + mLabel(month), BLUE); w.merge(1, 1, 1, 27, BLUE); w.heights[1] = 21;
    const header = r => { H.forEach((h, i) => w.set(r, i + 1, h, HD)); w.heights[r] = 30; };
    /* the KPIs of the section: same name, same direction, same kind of number */
    const groups = [], gk = {};
    if (many) people.forEach(p => p.kpis.forEach(k => { const g = String(k.d.name || '').trim().toLowerCase() + '|' + isMin(k.dir) + '|' + isPct(k.uom); if (!gk[g]) groups.push(gk[g] = { k, rows: [], ks: [] }); gk[g].ks.push(k); }));
    let r = many ? groups.length + 9 : 2; const totals = [];
    people.forEach(p => {
      header(r); const a = r + 1;
      p.kpis.forEach((k, i) => {
        const y = a + i, d = k.d, nf = isPct(k.uom) ? P : '', acts = k.r && Array.isArray(k.r.acts) ? k.r.acts : [], ev = [...new Set(acts.map(q => String(q.evid || '').trim()).filter(Boolean))], n = 'N' + y, o = 'O' + y, F = isMin(k.dir) ? n + '/' + o : o + '/' + n;
        const id = { b: 1, bd: 1, h: 'center', w: 1 };
        w.set(y, 1, i + 1, CC); w.set(y, 2, i ? null : p.name, id); w.set(y, 3, i ? null : String(p.enroll), id); w.set(y, 4, i ? null : p.desig, id);
        [label, d.bsc_perspective, d.kpi_charter, d.name, d.how_measured, d.frequency, k.uom].forEach((v, j) => w.set(y, 5 + j, v || '', TX));
        w.set(y, 12, k.weight, { nf: Math.abs(k.weight * 100 - Math.round(k.weight * 100)) < 1e-9 ? '0%' : P, h: 'center', bd: 1 }); w.set(y, 13, d.target_def || '', TX);
        w.set(y, 14, k.target, { nf, h: 'center', bd: 1 }); w.set(y, 15, k.ach, { nf, h: 'center', bd: 1 });
        w.set(y, 16, k.p, { nf: P, h: 'center', bd: 1 }, `IF(${o}="","",IFERROR(IF(${F}>1,1,${F}),""))`);
        w.set(y, 17, k.score, { nf: P, h: 'center', bd: 1 }, `IF(P${y}="",0,P${y}*L${y})`);
        w.set(y, 18, kband(k.p), TX, bandF('P' + y)); w.set(y, 19, init(k.p), CC, initF('P' + y)); w.set(y, 20, '', TX); w.set(y, 21, '', TX);
        k.next.forEach((v, j) => w.set(y, 22 + j, v, { nf, h: 'center', bd: 1 }));
        w.set(y, 25, d.description || '', TX); w.set(y, 26, ev.join('\n'), { bd: 1, w: 1, c: '0000FF' }); w.set(y, 27, d.kpi_driver || '', TX);
        if (/^https?:\/\/[^\s]+$/i.test(ev[0] || '')) w.links.push(['Z' + y, ev[0]]);
        if (refs) refs[p.enroll + '|' + k.code] = Q(tab) + 'P' + y;
        if (many) gk[String(d.name || '').trim().toLowerCase() + '|' + isMin(k.dir) + '|' + isPct(k.uom)].rows.push(y);
      });
      const z = a + p.kpis.length - 1; if (p.kpis.length > 1) [2, 3, 4].forEach(c => w.merges.push(L(c) + a + ':' + L(c) + z));
      const t = z + 2, sc = p.score == null ? 0 : p.score;
      w.set(t, 2, many ? 'Individual Score' : 'Total Score', TOT); w.set(t, 3, sc, Object.assign({}, TOT, { nf: P }), `MIN(1,SUM(Q${a}:Q${z}))`); w.set(t, 4, kband(sc), TOT, bandF('C' + t)); totals.push('C' + t);
      r = t + 3;
    });
    if (!many) return Q(tab) + totals[0];
    header(2);
    groups.forEach((g, i) => {
      const y = 3 + i, d = g.k.d, nf = isPct(g.k.uom) ? P : '', on = c => g.rows.map(q => c + q).join(','), wt = sum(g.ks.map(k => k.weight)) / N, s = sum(g.ks.map(k => k.score)) / N, some = g.ks.some(k => k.p != null), p = some && wt ? s / wt : null;
      const av = (c, f) => { const v = avg(g.ks.map(f).filter(q => q != null)); w.set(y, c, v, { nf: nf || '#,##0.00', h: 'center', bd: 1 }, `IFERROR(AVERAGE(${on(L(c))}),"")`); };
      w.set(y, 1, i + 1, CC); [2, 3, 4].forEach(c => w.set(y, c, c === 2 ? g.ks.length + ' of ' + N + ' people' : '', CC));
      [label, d.bsc_perspective, d.kpi_charter, d.name, d.how_measured, d.frequency, g.k.uom].forEach((v, j) => w.set(y, 5 + j, v || '', TX));
      w.set(y, 12, wt, { nf: P, h: 'center', bd: 1 }, `SUM(${on('L')})/${N}`); w.set(y, 13, d.target_def || '', TX);
      av(14, k => k.target); av(15, k => k.ach);
      w.set(y, 16, p, { nf: P, h: 'center', bd: 1 }, `IF(COUNT(${on('P')})=0,"",IFERROR(Q${y}/L${y},""))`); w.set(y, 17, s, { nf: P, h: 'center', bd: 1 }, `SUM(${on('Q')})/${N}`);
      w.set(y, 18, kband(p), TX, bandF('P' + y)); w.set(y, 19, init(p), CC, initF('P' + y)); w.set(y, 20, '', TX); w.set(y, 21, '', TX);
      [0, 1, 2].forEach(j => av(22 + j, k => k.next[j]));
      w.set(y, 25, d.description || '', TX); w.set(y, 26, '', TX); w.set(y, 27, d.kpi_driver || '', TX);
    });
    const e = 2 + groups.length, t = e + 2, all = sum(people.map(p => p.score || 0)) / N;
    w.set(t, 2, 'Total Score', TOT); w.set(t, 3, all, Object.assign({}, TOT, { nf: P }), `AVERAGE(${totals.join(',')})`); w.set(t, 4, kband(all), TOT, bandF('C' + t));
    w.set(t + 1, 2, 'Total Score = the average Individual Score of the ' + N + ' people below. In this summary, weightage and score are averages over all ' + N + ' people.', { sz: 9, c: '595959' });
    const sub = { b: 1, sz: 12, bg: '4A86E8', c: 'FFFFFF', h: 'center', bd: 1 }; w.set(t + 3, 1, 'Individual KPI Tracker', sub); w.merge(t + 3, 1, t + 3, 3, sub);
    return Q(tab) + 'C' + t;
  }
  function trackSheet(book, x, setup, refs) {
    const M = K().M, w = book.sheet(TRACK, { color: '0B1F3A', cols: [8, 18, 36, 26, 60, 40, 9, 16, 16, 11, 16].concat(x.months.reduce((a) => a.concat([11, 10]), []), [13, 11, 15, 46]) }), A = 'Aptos';
    const last = 12 + x.months.length * 2, yA = L(last), yS = L(last + 1), yT = L(last + 2);
    const t1 = { b: 1, sz: 16, bg: '0B1F3A', c: 'FFFFFF', h: 'center', fn: A }; w.set(1, 1, 'CBDO KPI & Tracking | ' + fyName(setup), t1); w.merge(1, 1, 1, last + 3, t1); w.heights[1] = 24;
    w.set(2, 1, 'Filled in from the employees\' KPI reports. Actual = the average achievement of the KPIs that feed each CBDO KPI, against their own targets. YTD = the average of the months.', { sz: 9, fn: A, c: '404040' });
    const hs = { b: 1, sz: 9, bg: 'C1E4F5', h: 'center', w: 1, bd: 1, fn: A }, lab = m => sh(m) + '-' + m.slice(2, 4);
    ['KPI Code', 'BSC Perspective', 'KPI Name', 'KPI Charter', 'Objective', 'KPI Driver', 'Weight', 'UOM', 'Polarity', 'YTD Target', 'SRF'].concat(...x.months.map(m => [lab(m) + ' Actual', lab(m) + ' Ach%']), ['YTD Achievement', 'YTD Score', 'Status', 'Remarks / Evidence Link']).forEach((h, i) => w.set(4, i + 1, h, hs)); w.heights[4] = 28;
    x.kpis.forEach((k, i) => {
      const y = 5 + i, bg = i % 2 ? 'C1E4F5' : 'FFFFFF', s = o => Object.assign({ sz: 9, bg, bd: 1, h: 'center', fn: A, w: 1 }, o), c = k.c;
      w.set(y, 1, c.code, s({ b: 1 })); [c.perspective, c.name, c.charter, c.objective, c.driver].forEach((v, j) => w.set(y, 2 + j, v || '', s(j < 2 ? { h: 'left' } : {})));
      w.set(y, 7, k.weight, s({ nf: '0%' })); w.set(y, 8, c.uom || '% of target met', s()); w.set(y, 9, 'Higher is better', s()); w.set(y, 10, k.target, s({ nf: '0%' })); w.set(y, 11, c.srf || 'Monthly', s());
      const ach = [];
      x.months.forEach((m, j) => {
        const a = L(12 + j * 2), b = k.by[m], cur = m === x.month, cells = b && cur ? b.src.map(q => refs[q.p.enroll + '|' + q.k.code]).filter(Boolean) : [];
        /* the report's month is linked to the section tabs; earlier months are kept as figures */
        const f = !cur ? '' : (c.from || {}).kind === 'team' ? Q(TOP) + 'B43' : cells.length && cells.length <= 200 && cells.join(',').length < 3500 ? `IF(COUNT(${cells.join(',')})=0,"",SUM(${cells.join(',')})/${cells.length})` : '';
        w.set(y, 12 + j * 2, b ? b.actual : null, s({ nf: P }), f); w.set(y, 13 + j * 2, b ? b.ach : null, s({ nf: P }), `IF(${a}${y}="","",MIN(1,${a}${y}/$J${y}))`); ach.push(L(13 + j * 2) + y);
      });
      w.set(y, last, k.ytd, s({ nf: P }), `IFERROR(AVERAGE(${ach.join(',')}),"")`); w.set(y, last + 1, k.score, s({ nf: '0.0' }), `IF(${yA}${y}="","",${yA}${y}*$G${y}*100)`);
      w.set(y, last + 2, track(k.ytd), s({ b: 1 }), `IF(${yA}${y}="","Awaiting Data",IF(ROUND(${yA}${y},6)>=0.8,"On Track",IF(ROUND(${yA}${y},6)>=0.5,"Watch","Off Track")))`);
      w.set(y, last + 3, (c.from || {}).kind === 'team' ? 'Final team KPI score' : k.now.src.length + ' employee KPIs, ' + k.now.src.filter(q => q.k.reported).length + ' reported', s({ h: 'left' })); w.heights[y] = 50;
    });
    const e = 4 + x.kpis.length, tt = { b: 1, sz: 10, bd: 1, h: 'center', fn: A, bg: 'D9EAD3' };
    w.set(e + 1, 3, 'Total', tt); w.set(e + 1, 7, sum(x.kpis.map(k => k.weight)), Object.assign({ nf: '0%' }, tt), `SUM(G5:G${e})`); w.set(e + 1, last + 1, x.total == null ? 0 : x.total, Object.assign({ nf: '0.0' }, tt), `SUM(${yS}5:${yS}${e})`);
    return { e, A: yA, S: yS, T: yT };
  }
  function topSheet(book, x, setup, tr, secRef, note) {
    const w = book.sheet(TOP, { grid: false, color: '156082', cols: [38, 30, 31, 27, 19, 22, 18, 30, 42, 20, 11, 28] }), A = 'Aptos', T = Q(TRACK), n = x.kpis.length, rg = c => `${T}$${c}$5:$${c}$${tr.e}`, cnt = v => `COUNTIF(${rg(tr.T)},"${v}")`, st = x.kpis.map(k => track(k.ytd)), num2 = v => st.filter(q => q === v).length;
    const t1 = { b: 1, sz: 18, bg: '0B1F3A', c: 'FFFFFF', h: 'center', fn: A }, h4 = { b: 1, sz: 10, bg: '173B57', c: 'FFFFFF', h: 'center', fn: A }, big = { b: 1, sz: 16, bg: 'F4F7FA', c: '0B1F3A', h: 'center', fn: A }, sm = { sz: 9, c: '334155', fn: A, h: 'center' };
    w.set(1, 1, 'CBDO BSC Perspective KPI Dashboard | ' + fyName(setup), t1); w.merge(1, 1, 1, 12, t1); w.heights[1] = 28;
    const s2 = { sz: 10, c: '404040', h: 'center', bg: 'EAF4FB', fn: A }; w.set(2, 1, note, s2); w.merge(2, 1, 2, 12, s2);
    [['Overall KPI Score', x.total == null ? 'Awaiting Data' : x.total, `IF(${cnt('<>Awaiting Data')}=0,"Awaiting Data",SUM(${rg(tr.S)}))`], ['Overall Status', overall(x.total), `IF(${cnt('<>Awaiting Data')}=0,"Awaiting Data",IF(ROUND(SUM(${rg(tr.S)}),4)>=90,"On Track",IF(ROUND(SUM(${rg(tr.S)}),4)>=70,"Watch","Off Track")))`],
      ['KPIs with Data', (n - num2('Awaiting Data')) + ' / ' + n, `${cnt('<>Awaiting Data')}&" / ${n}"`], ['On Track KPIs', num2('On Track'), cnt('On Track')]].forEach((q, i) => {
      const c = 1 + i * 2; w.set(4, c, q[0], h4); w.merge(4, c, 4, c + 1, h4); w.set(5, c, q[1], Object.assign({ nf: i ? '' : '0.0' }, big), q[2]); w.merge(5, c, 6, c + 1, big); });
    ['Perspective', 'Weight', 'YTD Score'].forEach((h, i) => w.set(5, 10 + i, h, Object.assign({}, h4, { sz: 9 })));
    [...new Set(x.kpis.map(k => k.c.perspective))].slice(0, 5).forEach((p, i) => { const y = 6 + i, l = x.kpis.filter(k => k.c.perspective === p); w.set(y, 10, p, sm); w.set(y, 11, sum(l.map(k => k.weight)), Object.assign({ nf: '0%' }, sm), `SUMIF(${rg('B')},J${y},${rg('G')})`); w.set(y, 12, sum(l.map(k => k.score || 0)), Object.assign({ nf: '0.0' }, sm), `SUMIF(${rg('B')},J${y},${rg(tr.S)})`); });
    const gold = { b: 1, sz: 12, bg: 'F2C94C', c: '0B1F3A', fn: A }; w.set(8, 1, 'KPI Executive Dashboard', gold); w.merge(8, 1, 8, 8, gold);
    ['KPI Name', 'Perspective', 'Weight', 'YTD Target', 'YTD Ach.', 'YTD Score', 'Status', 'Action Focus'].forEach((h, i) => w.set(9, i + 1, h, { b: 1, sz: 10, bg: '156082', c: 'FFFFFF', h: 'center', fn: A }));
    const act = { 'On Track': 'Maintain momentum', Watch: 'Review gap and recovery action', 'Off Track': 'Immediate management attention', 'Awaiting Data': 'Waiting for employee reports' };
    x.kpis.forEach((k, i) => {
      const y = 10 + i, z = 5 + i, bg = i % 2 ? 'FFFFFF' : 'C1E4F5', s = o => Object.assign({ sz: 9, c: '334155', bg, h: 'center', fn: A }, o), lk = c => T + c + z;
      w.set(y, 1, k.c.name, s({ h: 'left' }), lk('C')); w.set(y, 2, k.c.perspective, s({ h: 'left' }), lk('B')); w.set(y, 3, k.weight, s({ nf: '0%' }), lk('G')); w.set(y, 4, k.target, s({ nf: '0%' }), lk('J'));
      w.set(y, 5, k.ytd, s({ nf: '0.0%' }), lk(tr.A)); w.set(y, 6, k.score, s({ nf: '0.0' }), lk(tr.S)); w.set(y, 7, st[i], s({ b: 1, bg: 'E7EAEE' }), lk(tr.T));
      w.set(y, 8, act[st[i]], s(), `IF(G${y}="Awaiting Data","Waiting for employee reports",IF(G${y}="On Track","Maintain momentum",IF(G${y}="Watch","Review gap and recovery action","Immediate management attention")))`);
    });
    ['Status', 'Count', 'Meaning'].forEach((h, i) => w.set(12, 10 + i, h, Object.assign({}, h4, { sz: 9 })));
    [['On Track', '≥ 80% achievement'], ['Watch', '50% to < 80% achievement'], ['Off Track', '< 50% achievement'], ['Awaiting Data', 'No employee report yet']].forEach((q, i) => { w.set(13 + i, 10, q[0], Object.assign({}, sm, { b: 1 })); w.set(13 + i, 11, num2(q[0]), sm, cnt(q[0])); w.set(13 + i, 12, q[1], sm); });
    w.chart = { at: [0, 17, 8, 38], title: 'YTD achievement by CBDO KPI', name: '$E$9', label: 'YTD Ach.', cat: `$A$10:$A$${9 + n}`, val: `$E$10:$E$${9 + n}`, cats: x.kpis.map(k => k.c.name), vals: x.kpis.map(k => k.ytd) };
    /* section roll-up */
    const t = x.team, nc = t.cats.length, R = { sz: 11, bd: 1 }, Rc = { sz: 11, bd: 1, h: 'center', nf: P }, G = { sz: 11, bd: 1, h: 'center', nf: P, bg: 'D9EAD3' }, B = { b: 1, sz: 11, bg: '4A86E8', c: 'FFFFFF', bd: 1 }, V = { b: 1, sz: 11, bg: '674EA7', c: 'FFFFFF', bd: 1, h: 'center', w: 1 };
    const rf = a => `IF(${a}=0,"",IF(ROUND(${a},6)>=0.85,"🟢 Excellent",IF(ROUND(${a},6)>=0.6,"🟡 Acceptable",IF(ROUND(${a},6)>=0.5,"🔴 Risk","🚨 Critical"))))`, sc = t.score || 0;
    w.set(40, 1, 'CBDO Team KPI Summary - SECTION-BASED ROLL-UP', t1); w.merge(40, 1, 40, 12, t1);
    const s41 = Object.assign({}, s2, { sz: 11 }); w.set(41, 1, 'Final score is populated from one KPI sheet per section. Section scores roll up to their framework category; categories roll up to the CBDO score.', s41); w.merge(41, 1, 41, 12, s41);
    const c0 = 52, c1 = c0 + nc - 1, s0 = c1 + 6, y0 = s0 - 2; let y = s0;
    w.set(43, 1, 'Final Team KPI Score', B); w.set(43, 2, sc, Object.assign({}, G, { b: 1, sz: 12 }), `SUM(D${c0}:D${c1})`); w.set(44, 1, 'Performance Band', B); w.set(44, 2, rband(sc), { b: 1, sz: 10, h: 'center' }, rf('B43'));
    w.set(45, 1, 'Categories Covered', B); w.set(45, 2, nc, { b: 1, sz: 12, bg: 'E2F0D9', h: 'center' }, `COUNTA(A${c0}:A${c1})`); w.set(46, 1, 'Sections Covered', B); w.set(46, 2, t.sections.length, { b: 1, sz: 12, bg: 'E2F0D9', h: 'center' }, `COUNTA(B${s0}:B${s0 + t.sections.length - 1})`);
    const Bc = Object.assign({ h: 'center' }, B); w.set(50, 1, 'CATEGORY SCORE SUMMARY', Bc); w.merge(50, 1, 50, 5, Bc); ['Category', 'Framework Weight', 'Section Roll-up Score', 'Weighted Contribution', 'Status'].forEach((h, i) => w.set(51, i + 1, h, V));
    w.set(y0, 1, 'SECTION SCORE ROLL-UP', Bc); w.merge(y0, 1, y0, 9, Bc); ['Category', 'Section / Function', 'Source Sheet', 'Section Weight within Category', 'Section Score', 'Weighted Section Score', 'Status', 'Remarks', 'Action Item (If any)'].forEach((h, i) => w.set(s0 - 1, i + 1, h, V)); w.heights[s0 - 1] = 30;
    t.cats.forEach((c, i) => {
      const q = c0 + i, from = y;
      c.sections.forEach(s => {
        w.set(y, 1, c.name, R, 'A' + q); w.set(y, 2, s.label, R); w.set(y, 3, s.tab, R); w.set(y, 4, s.weight, Rc); w.set(y, 5, s.score, G, secRef[s.fn]); w.set(y, 6, s.part, Rc, `E${y}*D${y}`); w.set(y, 7, rband(s.score), { sz: 10, bd: 1 }, rf('E' + y));
        w.set(y, 8, s.done + ' of ' + s.people.length + ' people complete', { sz: 10, bd: 1 }); w.set(y, 9, '', { sz: 10, bd: 1, w: 1 }); y++;
      });
      w.set(q, 1, c.name, R); w.set(q, 2, c.weight, Rc); w.set(q, 3, c.score, G, `SUM(F${from}:F${y - 1})`); w.set(q, 4, c.part, Rc, `C${q}*B${q}`); w.set(q, 5, rband(c.score), { sz: 10, bd: 1 }, rf('C' + q));
    });
  }
  function teamBook(raw, setup, month) {
    const x = cbdoOf(raw, setup, month), t = x.team, book = Book(), refs = {}, secRef = {}, n = t.people.length, { mLabel } = K();
    if (!n) throw new Error('No KPIs were set for ' + mLabel(month) + '.');
    t.sections.forEach(s => { secRef[s.fn] = sectionSheet(book, s.tab, s.label, s.people, month, refs); });
    const tr = trackSheet(book, x, setup, refs);
    topSheet(book, x, setup, tr, secRef, mLabel(month) + ' · ' + (t.done === n ? 'Final: every KPI of all ' + n + ' people is reported.' : (month < K().openMonth() ? 'Closed: ' : 'Provisional: ') + t.done + ' of ' + n + ' people have reported every KPI. A KPI not reported counts as 0.'));
    return book.blob([TOP, TRACK].concat(t.sections.map(s => s.tab)));
  }
  async function make(what, month) {
    if (S.making) return; S.making = true; toast('Preparing the Excel file…');
    try {
      const { M, mLabel } = K();
      if (what === 'team') {
        await readAll();   /* always the latest reports */
        if (!S.setup) throw new Error(NOSETUP);
        const was = S.month; S.month = month; let b; try { b = teamBook(S.raw, S.setup, month); } finally { S.month = was; }
        saveFile(b, 'KPI Report ' + mLabel(month) + '.xlsx');
      } else {
        const me = cloud.me; await K().cfgReady();
        const [defs, tg, reps] = await Promise.all([M.defs(me.enroll), M.targets(me.enroll), M.reports(me.enroll, month)]);
        const p = personOf({ enroll: me.enroll, name: me.name, designation: me.designation, function_key: me.function_key }, rawOf(defs, tg, reps, []), month);
        if (!p.total) throw new Error('You have no KPIs for ' + mLabel(month) + '.');
        const book = Book(); sectionSheet(book, 'My KPI', (TABS[p.fn] || (defs[0] || {}).wing || 'KPI').replace(/_/g, ' '), [p], month);
        saveFile(book.blob(), 'KPI ' + p.name + ' ' + mLabel(month) + '.xlsx');
      }
      toast('Excel file downloaded.', 'success');
    } catch (e) { toast(e.message || 'Could not make the Excel file.', 'danger'); }
    S.making = false; if (ui.view === 'kpi' || ui.view === 'admin') renderView();
  }

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="kpiscore-"]') : null; if (!el) return;
    e.preventDefault(); e.stopPropagation(); const a = el.dataset.action;
    if (a === 'kpiscore-reload') { S.raw = null; load(); }
    else if (a === 'kpiscore-person' && allowed()) openPerson(el.dataset.enroll);
    else if (a === 'kpiscore-xlsx' && allowed()) make('team', el.dataset.month);
    else if (a === 'kpiscore-own') make('own', el.dataset.month);
  }, true);
  document.addEventListener('change', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-kpiscore]') : null; if (!el) return;
    S[el.dataset.kpiscore] = el.value; renderView();
  }, true);

  window.KPISCORE = { Book, cbdoFromTeam, zip, saveFile, allowed, render, cbdoCard, teamButton, ownButton, calc: { achOf, personOf, teamOf, cbdoOf, rawOf }, state: S, teamBook };
})();
