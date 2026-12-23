/* =========================================================================
   Marketing Led Revenue (ROMI) — loaded after the main app script.
   A brand's Marketing Led Revenue = offline gate (Brand Custodians) + digital
   gate (Digital) + PR, reported per SBU each month on the 1st–5th and signed
   off by the submitter's supervisor. Database rules: supabase/mlr.sql.
   ========================================================================= */
(function () {
  'use strict';
  const GATES = {
    offline: { label: 'Offline gate', fn: 'brand', team: 'Brand Custodians' },
    digital: { label: 'Digital gate', fn: 'digital', team: 'Digital' },
    pr: { label: 'PR', fn: 'pr', team: 'PR & Media' }
  };
  const GATE_OF_FN = { brand: 'offline', digital: 'digital', pr: 'pr' };
  const CHANNELS = ['Dealer / retailer meet', 'Trade promotion', 'Activation / BTL / health camp', 'Events & activations',
    'OOH (billboard, signage)', 'ATL (TV, print, radio)', 'Digital paid ads / boosting', 'Social media organic content', 'Influencer',
    'Website, SEO & e-commerce', 'CRM / SMS / WhatsApp / email', 'PR & media coverage', 'Partnership / corporate tie-up',
    'Networking / referral programme', 'Outlet / branch launch (marketing part)', 'Other'];
  const TRACE_WAYS = ['Dealer / retailer order list', 'Coupon or promo code', 'Hotline or toll-free number', 'Tracked link (UTM) or pixel',
    'MoU or corporate deal', 'CRM or customer list', 'Media monitoring or enquiry log', 'Other'];
  const ROMI_SHEET = 'https://docs.google.com/spreadsheets/d/12sGMJBre6zgjreVTylu3NLmBmmPDBSCLs14-e1rzZkk/edit';
  const WINDOW_DAYS = 5;
  const M = window.MLR = { sbus: [], cover: [], status: [], kpi: [], month: '', loadedFor: '', busy: false, shownPopup: false, tab: 'status' };

  /* ---------- small helpers ---------- */
  const fmtBDT = n => n == null || n === '' || isNaN(+n) ? '—' : Math.round(+n).toLocaleString('en-IN');
  const fmtCr = n => n == null || isNaN(+n) ? '—' : (+n / 1e7).toFixed(2) + ' Cr';
  const pad = n => String(n).padStart(2, '0');
  function dhakaToday() {
    const d = new Date(Date.now() + (6 * 60 + new Date().getTimezoneOffset()) * 60000);
    return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() };
  }
  function reportMonth() { const t = dhakaToday(); const d = new Date(t.y, t.m - 1, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-01'; }
  function monthLabel(iso) { const [y, m] = String(iso).split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }); }
  /* November 2026 was the first month, opened after its 1st–5th window: it is never marked late */
  const LATE_FROM = '2026-12-01';
  function lateExempt(month) { return String(month) < LATE_FROM; }
  function inWindow() { return dhakaToday().d <= WINDOW_DAYS; }
  function deadlineLabel(month) { const [y, m] = month.split('-').map(Number); return '5 ' + new Date(y, m, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }); }
  function on() { return typeof cloudSignedIn === 'function' && cloudSignedIn() && cloud.sb; }
  function myGate() { return on() && !isGuest() ? GATE_OF_FN[cloud.me.function_key] || '' : ''; }
  function sbuLabel(s) { const x = M.sbus.find(o => o.sbu === s); return x ? x.label : s; }
  function mySbus() {
    const g = myGate();
    if (!g) return [];
    if (g === 'pr') return M.sbus.filter(s => s.active !== false).map(s => s.sbu);
    return M.cover.filter(c => c.enroll === cloud.me.enroll).map(c => c.sbu)
      .sort((a, b) => (M.sbus.find(s => s.sbu === a) || {}).sort - (M.sbus.find(s => s.sbu === b) || {}).sort);
  }
  function approverOf(en) {
    const me = cloud.roster.find(e => e.enroll === en);
    if (!me) return null;
    const act = cloud.roster.filter(e => e.active !== false && e.enroll !== en);
    return act.find(e => normName(me.supervisor) && normName(e.name) === normName(me.supervisor))
      || act.find(e => e.role === 'lead' && e.function_key === me.function_key)
      || act.find(e => e.role === 'admin') || null;
  }
  const statusBadge = st => st === 'missing' ? badge('Not sent', 'neutral')
    : badge((DECISIONS[st] || { label: st }).label, (DECISIONS[st] || {}).tone || 'neutral');
  function errMsg(e) { return String((e && (e.message || e.error_description)) || e || 'Unknown error').replace(/^.*?ERROR:\s*/, ''); }

  /* ---------- data ---------- */
  async function loadBase() {
    if (M.sbus.length) return;
    const [s, c] = await Promise.all([cloud.sb.from('mlr_sbus').select('*').order('sort'), cloud.sb.from('mlr_cover').select('*')]);
    if (s.error) throw s.error;
    M.sbus = s.data || [];
    M.cover = (c && c.data) || [];
  }
  async function loadMonth(month) {
    const [st, k] = await Promise.all([cloud.sb.rpc('mlr_status', { p_month: month }), cloud.sb.rpc('mlr_kpi', { p_month: month })]);
    if (st.error) throw st.error;
    M.month = month;
    M.status = st.data || [];
    M.kpi = (k && k.data) || [];
    try { await loadCalc(month); } catch (e) { M.calc = []; }
    M.loadedFor = month;
  }
  /* Calculation settings and the Offline ROMI rows (with campaigns still running) for a month */
  async function loadCalc(month) {
    const [st, c] = await Promise.all([cloud.sb.from('mlr_settings').select('*').eq('id', 1), cloud.sb.rpc('mlr_offline_calc', { p_month: month })]);
    M.settings = (st && st.data && st.data[0]) || M.settings || { credit_pct: 60, profit_bar_pct: 20 };
    M.calc = (c && !c.error && c.data) || [];
    M.calcFor = month;
  }
  /* SBUs of my gate this month that still need a report (not sent, or rejected) */
  function openSbus() {
    const g = myGate();
    return mySbus().filter(s => {
      const r = M.status.find(x => x.sbu === s && x.gate === g);
      return !r || r.status === 'missing' || r.status === 'rejected';
    });
  }
  function myRevisionItems() {
    return (orders.so || []).filter(x => x.owner_enroll === cloud.me.enroll && x.kind === 'done' && x.decision === 'revision'
      && String(x.cal_id || '').indexOf('mlr:') === 0 && !soResubOf(x));
  }

  /* ---------- the monthly activity in the person's own calendar ---------- */
  const CAL_ID = 'cal-mlr-monthly';
  function ensureCalendarTask() {
    if (!myGate() || cloud.viewing !== cloud.me.name || !Array.isArray(state.calendar)) return null;
    let c = state.calendar.find(a => a.mlr || a.id === CAL_ID);
    const ap = approverOf(cloud.me.enroll);
    if (!c) {
      const t = dhakaToday();
      c = {
        id: CAL_ID, mlr: true, activity: 'Marketing Led Revenue', owner: cloud.me.name, signoff: ap ? ap.name : '',
        status: 'not_started', date: t.y + '-' + pad(t.m + 1) + '-01', timeline: 'single', frequency: 'monthly',
        monthlyMode: 'first_days', lastDays: WINDOW_DAYS, weekdays: [], hours: 1, category: 'Repetitive', objective: 'Revenue',
        details: 'Report last month\'s marketing-led revenue (' + GATES[myGate()].label + ') for each SBU you cover, with evidence, by the 5th.',
        evidence: '', statusOverrides: {}
      };
      state.calendar.push(c);
      save();
    } else if (ap && c.signoff !== ap.name) { c.signoff = ap.name; save(); }
    return c;
  }
  /* once every SBU of mine is sent for the month, the activity's days this month are done */
  function syncCalendarDone() {
    const c = ensureCalendarTask();
    if (!c || M.loadedFor !== reportMonth() || !mySbus().length) return;
    const done = !openSbus().length;
    const t = dhakaToday();
    let changed = false;
    for (let d = 1; d <= 10; d++) {
      const ds = t.y + '-' + pad(t.m + 1) + '-' + pad(d);
      if (!calOccursOn(c, ds)) continue;
      const cur = (c.statusOverrides && c.statusOverrides[ds]) || c.status || 'not_started';
      if (done && cur !== 'done') { calSetStatus(c, ds, 'done'); changed = true; }
    }
    if (changed) { save(); if (ui.view === 'calendar' || ui.view === 'tasks') renderView(); }
  }

  /* ---------- the form ---------- */
  /* Brand Custodians report offline campaigns only; [name, months it keeps working] as in the Google ROMI system */
  const OFF_CHANNELS = [['Dealer / retailer meet', 1], ['Trade promotion', 1], ['Activation / BTL / health camp', 1], ['Events & activations', 3],
    ['OOH (billboard, signage)', 1], ['ATL (TV, print, radio)', 3], ['Gift & printing / POSM', 2], ['Partnership / corporate tie-up', 6],
    ['Networking / referral programme', 3], ['Outlet / branch launch (marketing part)', 12], ['CRM / SMS / WhatsApp / email', 1],
    ['Research & consultancy', 6], ['Other', 1]];
  const KINDS = ['Campaign', 'Always-on (every month)', 'Event & networking', 'Partnership', 'Trade promotion', 'Brand asset / launch', 'Other'];
  const METHODS = {
    source: { label: 'We record where each customer came from (offline marketing)', value: 'Sales from customers brought by offline marketing (BDT)' },
    share: { label: 'Strategic Planning gave us the marketing share %', value: 'Marketing share of sales (%)' },
    baseline: { label: 'We estimate what sales would have been without offline marketing', value: 'Expected sales without offline marketing (BDT)' },
    traced: { label: 'Only the revenue traced to our campaigns', value: '' }
  };
  const chMonths = ch => { const x = OFF_CHANNELS.find(c => c[0] === ch); return x ? x[1] : 1; };
  const num = v => (v === '' || v == null || isNaN(+v)) ? 0 : +v;
  function draftKey(month) { return 'mms_mlr_draft:' + cloud.me.enroll + ':' + month; }
  function emptyLine() { return { activity: '', kind: '', channel: '', spend: '', effort: '', months: '', revenue: '', how: '', evidence: '' }; }
  const opt = (list, v, ph) => `<option value="">${esc(ph)}</option>` + list.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('');
  /* Digital / PR: one table row per activity */
  function lineRow(sbuIdx, i, l) {
    return `<tr data-line="${i}">
      <td><input type="text" class="mlr-in" data-k="activity" value="${esc(l.activity)}" placeholder="e.g. Meta lead ads, December" maxlength="200"></td>
      <td><select class="mlr-in" data-k="channel">${opt(CHANNELS, l.channel, 'Channel…')}</select></td>
      <td><input type="number" class="mlr-in num" data-k="spend" value="${esc(l.spend)}" min="0" step="1" placeholder="0"></td>
      <td><input type="number" class="mlr-in num" data-k="revenue" value="${esc(l.revenue)}" min="0" step="1" placeholder="0"></td>
      <td><select class="mlr-in" data-k="how">${opt(TRACE_WAYS, l.how, 'How traced…')}</select></td>
      <td><input type="url" class="mlr-in" data-k="evidence" value="${esc(l.evidence)}" placeholder="https://…"></td>
      <td><button type="button" class="icon-btn mlr-del" title="Remove this activity" aria-label="Remove">${icon('trash', 15)}</button></td>
    </tr>`;
  }
  /* Brand Custodian: one card per offline campaign */
  function campCard(i, l) {
    const f = (k, label, input) => `<div class="field" style="margin:0"><label style="font-size:12px">${label}</label>${input}</div>`;
    const n = (k, ph, extra) => `<input type="number" class="mlr-in num" data-k="${k}" value="${esc(l[k] == null ? '' : l[k])}" min="0" step="1" placeholder="${ph}"${extra || ''}>`;
    return `<div class="mlr-camp" data-line="${i}" style="border:1px solid var(--line, #e5e7eb);border-radius:10px;padding:10px;margin-top:8px">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr)) auto;gap:8px;align-items:end">
        ${f('activity', 'Campaign / activity', `<input type="text" class="mlr-in" data-k="activity" value="${esc(l.activity)}" placeholder="e.g. Dealer meet, Chattogram" maxlength="200">`)}
        ${f('kind', 'Type', `<select class="mlr-in" data-k="kind">${opt(KINDS, l.kind, 'Type…')}</select>`)}
        ${f('channel', 'Channel (offline)', `<select class="mlr-in" data-k="channel">${opt(OFF_CHANNELS.map(c => c[0]), l.channel, 'Channel…')}</select>`)}
        <button type="button" class="icon-btn mlr-del" title="Remove this campaign" aria-label="Remove">${icon('trash', 15)}</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px">
        ${f('spend', 'Amount spent (BDT)', n('spend', '0'))}
        ${f('effort', 'Staff effort value (BDT, optional)', n('effort', '0'))}
        ${f('months', 'Months it keeps working', n('months', String(chMonths(l.channel)), ' max="60"'))}
        ${f('revenue', 'Revenue traced to it (BDT)', n('revenue', '0'))}
      </div>
      <div class="mlr-trace" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;margin-top:8px">
        ${f('how', 'How the revenue is traced', `<select class="mlr-in" data-k="how">${opt(TRACE_WAYS, l.how, 'How traced…')}</select>`)}
        ${f('evidence', 'Evidence link', `<input type="url" class="mlr-in" data-k="evidence" value="${esc(l.evidence)}" placeholder="https://… (order list, coupon sheet, MoU)">`)}
      </div>
      <div class="small muted mlr-camp-calc" style="margin-top:6px"></div>
    </div>`;
  }
  function calcRow(sbu) { return (M.calcFor === M.formMonth ? M.calc : []).find(x => x.sbu === sbu) || null; }
  function offlineSection(it, idx) {
    const lines = it.lines && it.lines.length ? it.lines : [emptyLine()];
    const m = it.method || '';
    const run = (calcRow(it.sbu) || {}).running || [];
    const v = k => esc(it[k] == null ? '' : it[k]);
    return `<div class="card mlr-sbu" data-sbu="${esc(it.sbu)}" data-gate="offline" style="padding:14px;margin-bottom:12px">
      <h3 style="margin:0">${esc(sbuLabel(it.sbu))}</h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:10px">
        <div class="field" style="margin:0"><label>SBU total sales for the month (BDT)</label><input type="number" class="mlr-top" data-k="total_sales" min="0" step="1" value="${v('total_sales')}"></div>
        <div class="field" style="margin:0"><label>Gross profit %</label><input type="number" class="mlr-top" data-k="gp_pct" min="0" max="100" step="0.1" value="${v('gp_pct')}"></div>
        <div class="field" style="margin:0"><label>New customers (optional)</label><input type="number" class="mlr-top" data-k="new_customers" min="0" step="1" value="${v('new_customers')}"></div>
      </div>
      <div class="field" style="margin-top:10px"><label>How do you know offline marketing's part of the sales?</label>
        ${Object.keys(METHODS).map(k => `<label class="check-field" style="display:flex;margin:4px 0"><input type="radio" class="mlr-method" name="mlrm_${idx}" value="${k}"${m === k ? ' checked' : ''}><span>${esc(METHODS[k].label)}</span></label>`).join('')}
        <div class="mlr-mval" style="margin:6px 0 0 26px;max-width:340px${m && m !== 'traced' ? '' : ';display:none'}"><label class="small mlr-mval-label">${esc(m && METHODS[m] ? METHODS[m].value : '')}</label>
          <input type="number" class="mlr-top" data-k="method_value" min="0" step="0.01" value="${v('method_value')}"></div>
      </div>
      <h4 style="margin:14px 0 0">Offline campaigns this month</h4>
      <p class="small muted" style="margin:2px 0 0">Only offline work — Digital and PR report their own. Cost (spend + staff effort) is spread over the months it keeps working.</p>
      <div class="mlr-camps">${lines.map((l, i) => campCard(i, l)).join('')}</div>
      <button type="button" class="btn sm mlr-add" style="margin-top:8px">${icon('plus', 14)}<span>Add campaign</span></button>
      ${run.length ? `<div class="small" style="margin-top:10px"><b>Still running from earlier months</b> (their monthly cost counts this month):
        <ul style="margin:4px 0 0 18px">${run.map(c => `<li>${esc(c.activity)} — ${esc(c.channel || '')}, started ${esc(monthLabel(c.started))}, ${fmtBDT(c.per_month)} BDT a month for ${c.months} months</li>`).join('')}</ul></div>` : ''}
      <div class="mlr-calc" style="margin-top:12px;background:var(--surface-2, #f1f5f9);border-radius:10px;padding:10px 12px"></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-top:10px">
        <div class="field" style="margin:0"><label>Detailed ROMI sheet link (optional — can be added later)</label><input type="url" class="mlr-top" data-k="romi_link" value="${v('romi_link')}" placeholder="https://docs.google.com/…"></div>
        <div class="field" style="margin:0"><label>Notes (optional)</label><textarea class="mlr-top" data-k="notes" rows="2" maxlength="1000">${esc(it.notes || '')}</textarea></div>
      </div>
    </div>`;
  }
  function sbuSection(it, idx, gate) {
    if (gate === 'offline') return offlineSection(it, idx);
    const lines = it.lines && it.lines.length ? it.lines : [emptyLine()];
    return `<div class="card mlr-sbu" data-sbu="${esc(it.sbu)}" data-gate="${esc(gate)}" style="padding:14px;margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <h3 style="margin:0">${esc(sbuLabel(it.sbu))}</h3>
        <label class="check-field"><input type="checkbox" class="mlr-none"${it.no_revenue ? ' checked' : ''}><span>No marketing-led revenue this month</span></label>
      </div>
      <div class="table-wrap flat mt-12"><table class="data-table mlr-lines">
        <thead><tr><th>Activity</th><th>Channel</th><th class="num">Spend (BDT)</th><th class="num">Revenue it brought (BDT)</th><th>How traced</th><th>Evidence link</th><th></th></tr></thead>
        <tbody>${lines.map((l, i) => lineRow(idx, i, l)).join('')}</tbody>
      </table></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;flex-wrap:wrap;gap:8px">
        <button type="button" class="btn sm mlr-add">${icon('plus', 14)}<span>Add activity</span></button>
        <span class="muted small mlr-sum"></span>
      </div>
      <div class="field" style="margin-top:8px"><label>Notes (optional)</label><textarea class="mlr-top" data-k="notes" rows="2" maxlength="1000">${esc(it.notes || '')}</textarea></div>
    </div>`;
  }
  function readForm(box) { return $$('.mlr-sbu', box).map(readSection); }
  function readSection(sec) {
    {
      const off = sec.dataset.gate === 'offline';
      const it = { sbu: sec.dataset.sbu, lines: [] };
      if (!off) it.no_revenue = sec.querySelector('.mlr-none').checked;
      $$('.mlr-top', sec).forEach(el => { it[el.dataset.k] = el.value.trim(); });
      if (off) { const m = sec.querySelector('.mlr-method:checked'); it.method = m ? m.value : ''; if (it.method === 'traced') it.method_value = ''; }
      $$('[data-line]', sec).forEach(tr => {
        const l = {};
        $$('.mlr-in', tr).forEach(el => { l[el.dataset.k] = el.value.trim(); });
        if (off && !l.months) l.months = String(chMonths(l.channel));
        if (['activity', 'channel', 'spend', 'effort', 'revenue', 'evidence'].some(k => (l[k] || '') !== '')) it.lines.push(l);
      });
      return it;
    }
  }
  /* The Offline gate calculation (the database repeats it on submit) */
  function calcOffline(it) {
    const sales = num(it.total_sales), gp = num(it.gp_pct) / 100, mv = num(it.method_value), credit = num((M.settings || {}).credit_pct || 60);
    const traced = it.lines.reduce((a, l) => a + num(l.revenue), 0);
    const est = it.method === 'source' ? mv * credit / 100 : it.method === 'share' ? sales * mv / 100 : it.method === 'baseline' ? Math.max(sales - mv, 0) : 0;
    const revenue = Math.max(est, traced);
    const costNew = it.lines.reduce((a, l) => a + (num(l.spend) + num(l.effort)) / Math.max(1, Math.round(num(l.months) || 1)), 0);
    const carried = num((calcRow(it.sbu) || {}).cost_carried);
    const cost = costNew + carried, profit = revenue * gp;
    const romi = cost > 0 ? (profit - cost) / cost * 100 : null;
    const bar = num((M.settings || {}).profit_bar_pct == null ? 20 : M.settings.profit_bar_pct);
    const verdict = cost === 0 ? 'No marketing cost' : romi >= bar ? 'Profitable' : profit >= cost ? 'Break-even' : revenue > 0 ? 'Sales up, profit down' : 'Value lost';
    return { sales, gp, credit, est, traced, revenue, costNew, carried, cost, profit, romi, verdict };
  }
  const pctS = x => x == null || !isFinite(x) ? '—' : (Math.round(x * 10) / 10) + '%';
  function calcHtml(it, c) {
    const m = it.method;
    const estLine = !m ? 'Choose how you know offline marketing\'s part of the sales.'
      : m === 'source' ? `Estimate: ${fmtBDT(num(it.method_value))} × ${c.credit}% credit = <b>${fmtBDT(c.est)}</b>`
      : m === 'share' ? `Estimate: ${fmtBDT(c.sales)} × ${num(it.method_value)}% = <b>${fmtBDT(c.est)}</b>`
      : m === 'baseline' ? `Estimate: ${fmtBDT(c.sales)} − ${fmtBDT(num(it.method_value))} = <b>${fmtBDT(c.est)}</b>`
      : 'Estimate: not used (only traced revenue counts)';
    const tone = c.verdict === 'Profitable' ? 'success' : c.verdict === 'Break-even' || c.verdict === 'No marketing cost' ? 'neutral' : 'warning';
    return `<div class="small" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:4px 18px">
      <div>${estLine}</div><div>Revenue traced to campaigns: <b>${fmtBDT(c.traced)}</b></div>
      <div style="font-size:14px">Offline gate Marketing Led Revenue (the larger): <b>${fmtBDT(c.revenue)} BDT</b></div>
      <div>Share of total sales: <b>${c.sales > 0 ? pctS(c.revenue / c.sales * 100) : '—'}</b></div>
      <div>Cost this month: ${fmtBDT(c.costNew)} new${c.carried ? ' + ' + fmtBDT(c.carried) + ' still running' : ''} = <b>${fmtBDT(c.cost)}</b></div>
      <div>Gross profit from it: ${fmtBDT(c.revenue)} × ${pctS(c.gp * 100)} = <b>${fmtBDT(c.profit)}</b></div>
      <div style="font-size:14px">ROMI = (gross profit − cost) ÷ cost = <b>${pctS(c.romi)}</b> ${badge(c.verdict, tone)}</div>
    </div>`;
  }
  function campCalcText(l, gp) {
    const cost = num(l.spend) + num(l.effort), mo = Math.max(1, Math.round(num(l.months) || chMonths(l.channel))), rev = num(l.revenue);
    if (!cost && !rev) return '';
    return 'Cost ' + fmtBDT(cost) + (mo > 1 ? ' → ' + fmtBDT(cost / mo) + ' a month for ' + mo + ' months' : ' this month') +
      (rev > 0 && cost > 0 ? ' · campaign ROMI ' + pctS((rev * gp - cost) / cost * 100) + ' (traced revenue × GP% vs cost)' : '');
  }
  function updateSums(box) {
    let tr = 0, ts = 0;
    $$('.mlr-sbu', box).forEach(sec => {
      if (sec.dataset.gate === 'offline') {
        const it = readSection(sec);
        const c = calcOffline(it);
        sec.querySelector('.mlr-calc').innerHTML = calcHtml(it, c);
        const mv = sec.querySelector('.mlr-mval'), m = it.method;
        mv.style.display = m && m !== 'traced' ? '' : 'none';
        mv.querySelector('.mlr-mval-label').textContent = m && METHODS[m] ? METHODS[m].value : '';
        $$('.mlr-camp', sec).forEach(card => {
          const l = {}; $$('.mlr-in', card).forEach(el => { l[el.dataset.k] = el.value.trim(); });
          card.querySelector('.mlr-camp-calc').textContent = campCalcText(l, c.gp);
          const mo = card.querySelector('[data-k=months]'); mo.placeholder = String(chMonths(l.channel));
        });
        tr += c.revenue; ts += c.cost;
        return;
      }
      let r = 0, s = 0;
      $$('tr[data-line]', sec).forEach(t => { r += num(t.querySelector('[data-k=revenue]').value); s += num(t.querySelector('[data-k=spend]').value); });
      tr += r; ts += s;
      sec.querySelector('.mlr-sum').textContent = 'Revenue ' + fmtBDT(r) + ' BDT · spend ' + fmtBDT(s) + ' BDT' + (s > 0 ? ' · ' + (r / s).toFixed(1) + '× return' : '');
    });
    const tot = box.querySelector('#mlrTotal');
    if (tot) tot.textContent = 'Total: revenue ' + fmtBDT(tr) + ' BDT · cost ' + fmtBDT(ts) + ' BDT';
  }
  function checkLocal(items, gate) {
    if (!items.length) return 'Choose at least one SBU.';
    for (const it of items) {
      const nm = sbuLabel(it.sbu);
      let rev = 0;
      for (const l of it.lines) {
        if (!l.activity) return nm + ': every ' + (gate === 'offline' ? 'campaign' : 'activity') + ' needs a name.';
        const r = num(l.revenue); rev += r;
        if (gate === 'offline') {
          if (!l.channel) return nm + ': choose the channel for “' + l.activity + '”.';
          if (num(l.spend) + num(l.effort) <= 0) return nm + ': enter the amount spent, or the staff effort value, for “' + l.activity + '”.';
          const mo = num(l.months); if (mo < 1 || mo > 60) return nm + ': months “' + l.activity + '” keeps working must be 1 to 60.';
        }
        if (r > 0 && !l.how) return nm + ': say how the revenue of “' + l.activity + '” is traced.';
        if (r > 0 && !/^https?:\/\//i.test(l.evidence)) return nm + ': add an evidence link (starting http) for “' + l.activity + '”.';
        if (it.no_revenue && r > 0) return nm + ': you ticked “no marketing-led revenue” but an activity has revenue.';
      }
      if (gate !== 'offline') {
        if (!it.no_revenue && rev <= 0) return nm + ': add the activities that brought revenue, or tick “No marketing-led revenue this month”.';
        continue;
      }
      if (it.total_sales === '' || num(it.total_sales) < 0) return nm + ': enter the SBU’s total sales for the month.';
      if (it.gp_pct === '' || num(it.gp_pct) < 0 || num(it.gp_pct) > 100) return nm + ': enter gross profit % (0–100).';
      if (!it.method) return nm + ': choose how you know offline marketing’s part of the sales.';
      if (it.method !== 'traced' && it.method_value === '') return nm + ': enter ' + METHODS[it.method].value.toLowerCase() + '.';
      if (it.method === 'source' && num(it.method_value) > num(it.total_sales)) return nm + ': sales from marketing customers cannot be more than total sales.';
      if (it.method === 'share' && num(it.method_value) > 100) return nm + ': the marketing share must be 0–100%.';
      if (rev > num(it.total_sales)) return nm + ': revenue traced to the campaigns cannot be more than total sales.';
      if (it.romi_link && !/^https?:\/\//i.test(it.romi_link)) return nm + ': the ROMI sheet link must start with http.';
    }
    return '';
  }

  /* opts: { prev: sign-off item sent back for revision } */
  async function openForm(opts) {
    opts = opts || {};
    if (!on() || isGuest()) return;
    const gate = myGate();
    if (!gate) { toast('Only Brand, Digital and PR submit Marketing Led Revenue.', 'warning'); return; }
    try { await loadBase(); } catch (e) { toast('Could not load Marketing Led Revenue: ' + errMsg(e), 'danger'); return; }
    let month = reportMonth(), items = [], prev = opts.prev || null;
    if (prev) {
      const r = await cloud.sb.from('mlr_reports').select('*').eq('batch_id', String(prev.cal_id).slice(4)).order('sbu');
      if (r.error || !(r.data || []).length) { toast('Could not open the report that was sent back.', 'danger'); return; }
      month = r.data[0].month;
      items = r.data.map(x => ({ sbu: x.sbu, no_revenue: x.no_revenue, total_sales: x.total_sales, gp_pct: x.gp_pct, notes: x.notes || '',
        method: x.method || '', method_value: x.method_value, new_customers: x.new_customers, romi_link: x.romi_link || '',
        lines: (x.lines || []).map(l => Object.assign(emptyLine(), l)) }));
    } else {
      try { await loadMonth(month); } catch (e) { toast('Could not load Marketing Led Revenue: ' + errMsg(e), 'danger'); return; }
      const open = openSbus();
      if (!open.length) {
        const rev = myRevisionItems();
        if (rev.length) { openForm({ prev: rev[0] }); return; }
        toast('Every SBU you cover is already sent for ' + monthLabel(month) + '.', 'success');
        return;
      }
      let draft = {};
      try { draft = JSON.parse(localStorage.getItem(draftKey(month)) || '{}'); } catch (e) { draft = {}; }
      const pick = gate === 'pr' ? (draft.picked || []) : open;
      items = open.filter(s => pick.indexOf(s) !== -1).map(s => (draft.items || []).find(x => x.sbu === s) || { sbu: s, lines: [] });
    }
    M.formMonth = month;
    if (gate === 'offline') await loadCalc(month);
    const ap = prev ? (cloud.roster.find(e => e.enroll === prev.signoff_enroll) || null) : approverOf(cloud.me.enroll);
    const done = prev ? [] : M.status.filter(x => x.gate === gate && x.covered_by_me && ['pending', 'approved', 'revision'].indexOf(x.status) !== -1);
    const openAll = prev ? items.map(i => i.sbu) : openSbus();
    const late = !prev && !inWindow() && !lateExempt(month);
    $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal lg" role="dialog" aria-modal="true" id="mlrModal" style="width:min(1100px,100%)">
      <div class="modal-head"><div>
        <h2>Marketing Led Revenue — ${esc(monthLabel(month))}</h2>
        <p>${esc(GATES[gate].label)} · ${prev ? 'Resubmit after revision' : lateExempt(month) ? 'first month — not marked late' : 'due by ' + esc(deadlineLabel(month))} · signed off by ${esc(ap ? ap.name : 'your supervisor')}</p>
      </div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <div class="modal-body" style="overflow:auto;max-height:calc(92vh - 150px)">
        ${prev && prev.decision_note ? `<div class="callout warning mb-12">${icon('alert', 18)}<div><b>${esc(nameOfEnroll(prev.signoff_enroll))} asked:</b> ${esc(prev.decision_note)}</div></div>` : ''}
        ${late ? `<div class="callout warning mb-12">${icon('clock', 18)}<div>The window was the 1st–5th. You can still send it; it will be marked late.</div></div>` : ''}
        ${gate === 'offline' ? `<p class="muted small">For each SBU enter the month's sales and gross profit %, choose how you know offline marketing's part of the sales, and list your <b>offline</b> campaigns with what they cost. The MMS works out the Offline gate Marketing Led Revenue and the ROMI as you type — the same way as the <a href="${ROMI_SHEET}" target="_blank" rel="noopener">Google ROMI system</a>. Digital and PR report their own revenue. Your supervisor approves it; only approved figures count in the KPI.</p>` :
        `<p class="muted small">List each marketing activity of ${esc(monthLabel(month))} with what it cost and the sales it brought, how you traced those sales and a link to the evidence. Only sales your gate brought: ${gate === 'offline' ? 'leave out PR and digital sales (they report their own).' : gate === 'digital' ? 'sales traced to digital work only.' : 'sales traced to PR work only.'} Your supervisor approves it; only approved figures count in the KPI.</p>`}
        ${done.length ? `<p class="small">${icon('check', 14)} Already sent: ${done.map(x => esc(sbuLabel(x.sbu)) + ' (' + esc(x.submitter || '') + ', ' + esc((DECISIONS[x.status] || {}).label || x.status) + ')').join(' · ')}</p>` : ''}
        ${gate === 'pr' && !prev ? `<div class="field"><label>SBUs in this submission</label><div class="check-grid" id="mlrPick">${openAll.map(s => `<label class="check-field"><input type="checkbox" value="${esc(s)}"${items.some(i => i.sbu === s) ? ' checked' : ''}><span>${esc(sbuLabel(s))}</span></label>`).join('')}</div>
          <small class="hint">Tick each SBU you report now. Every SBU needs a PR report each month — tick “No marketing-led revenue” where there was none.</small></div>` : ''}
        <div id="mlrSbus">${items.map((it, i) => sbuSection(it, i, gate)).join('')}</div>
        ${gate === 'pr' && !prev && !items.length ? '<p class="muted" id="mlrNone">Tick the SBUs above to fill them in.</p>' : ''}
      </div>
      <div class="modal-foot" style="justify-content:space-between">
        <span class="small" id="mlrTotal"></span>
        <div style="display:flex;gap:8px"><button type="button" class="btn" data-action="close-modal">Later</button>
        <button type="button" class="btn primary" id="mlrSend">${prev ? 'Resubmit' : 'Submit'} to ${esc(ap ? ap.name : 'supervisor')}</button></div>
      </div></div></div>`;
    document.body.classList.add('modal-open');
    modalState = { fields: [], onCancel: null };
    const box = $('#mlrModal');
    const saveDraft = () => { if (prev) return; try { localStorage.setItem(draftKey(month), JSON.stringify({ picked: $$('#mlrPick input:checked', box).map(x => x.value), items: readForm(box) })); } catch (e) { /* ignore */ } };
    const wire = () => updateSums(box);
    box.addEventListener('input', () => { wire(); saveDraft(); });
    box.addEventListener('change', e => {
      if (e.target.closest('#mlrPick')) {
        const cur = readForm(box), picked = $$('#mlrPick input:checked', box).map(x => x.value);
        let draft = {}; try { draft = JSON.parse(localStorage.getItem(draftKey(month)) || '{}'); } catch (er) { /* ignore */ }
        const keep = picked.map(s => cur.find(x => x.sbu === s) || (draft.items || []).find(x => x.sbu === s) || { sbu: s, lines: [] });
        $('#mlrSbus', box).innerHTML = keep.map((it, i) => sbuSection(it, i, gate)).join('');
        const none = $('#mlrNone', box); if (none) none.remove();
      }
      wire(); saveDraft();
    });
    box.addEventListener('click', e => {
      const add = e.target.closest('.mlr-add'), del = e.target.closest('.mlr-del');
      if (add && add.closest('.mlr-sbu').dataset.gate === 'offline') {
        const wrap = add.closest('.mlr-sbu').querySelector('.mlr-camps');
        wrap.insertAdjacentHTML('beforeend', campCard(wrap.children.length, emptyLine()));
        wrap.lastElementChild.querySelector('input').focus();
        wire(); saveDraft();
      } else if (add) {
        const tb = add.closest('.mlr-sbu').querySelector('tbody');
        tb.insertAdjacentHTML('beforeend', lineRow(0, tb.children.length, emptyLine()));
        tb.lastElementChild.querySelector('input').focus();
      }
      if (del && del.closest('.mlr-camps')) {
        const wrap = del.closest('.mlr-camps');
        if (wrap.children.length > 1) del.closest('.mlr-camp').remove();
        else $$('input,select', del.closest('.mlr-camp')).forEach(x => { x.value = ''; });
        wire(); saveDraft();
      } else if (del) {
        const tb = del.closest('tbody');
        if (tb.children.length > 1) del.closest('tr').remove();
        else $$('input,select', del.closest('tr')).forEach(x => { x.value = ''; });
        wire(); saveDraft();
      }
    });
    wire();
    $('#mlrSend', box).addEventListener('click', async () => {
      const items2 = readForm(box);
      const bad = checkLocal(items2, gate);
      if (bad) { toast(bad, 'warning'); return; }
      const btn = $('#mlrSend', box);
      btn.disabled = true;
      const r = await cloud.sb.rpc('mlr_submit', { p_month: month, p_items: items2, p_prev: prev ? prev.id : null });
      btn.disabled = false;
      if (r.error) { toast(errMsg(r.error), 'danger'); return; }
      try { localStorage.removeItem(draftKey(month)); } catch (e) { /* ignore */ }
      closeModal();
      toast('Sent to ' + (ap ? ap.name : 'your supervisor') + ' for sign-off' + (r.data && r.data.late ? ' (marked late)' : '') + '.', 'success');
      try { await loadMonth(reportMonth()); } catch (e) { /* ignore */ }
      if (typeof ordersLoad === 'function') ordersLoad(false);
      syncCalendarDone();
      if (ui.view === 'mlr') renderView();
    });
  }

  /* The Offline gate calculation as saved, for the report view */
  function offlineView(x) {
    const it = { sbu: x.sbu, total_sales: x.total_sales, gp_pct: x.gp_pct, method: x.method, method_value: x.method_value, lines: x.lines || [] };
    const c = calcOffline(it);
    if (x.credit_pct != null) c.credit = +x.credit_pct;
    c.est = num(x.est_revenue); c.traced = num(x.traced_revenue); c.revenue = num(x.revenue); c.profit = c.revenue * c.gp;
    c.romi = c.cost > 0 ? (c.profit - c.cost) / c.cost * 100 : null;
    const run = (calcRow(x.sbu) || {}).running || [];
    return `<p class="small muted">Total sales ${fmtBDT(x.total_sales)} BDT · gross profit ${x.gp_pct == null ? '—' : esc(x.gp_pct) + '%'}${x.new_customers != null ? ' · ' + fmtBDT(x.new_customers) + ' new customers' : ''} · method: ${esc(x.method && METHODS[x.method] ? METHODS[x.method].label : '—')}</p>
      <div style="background:var(--surface-2, #f1f5f9);border-radius:10px;padding:10px 12px;margin:6px 0">${calcHtml(it, c)}</div>
      ${(x.lines || []).length ? `<div class="table-wrap flat"><table class="data-table"><thead><tr><th>Campaign</th><th>Type</th><th>Channel</th><th class="num">Spent</th><th class="num">Staff effort</th><th class="num">Months</th><th class="num">Cost this month</th><th class="num">Traced revenue</th><th class="num">ROMI</th><th>How traced</th><th>Evidence</th></tr></thead><tbody>
        ${x.lines.map(l => { const cost = num(l.spend) + num(l.effort), mo = Math.max(1, num(l.months) || 1); return `<tr><td>${esc(l.activity)}</td><td>${esc(l.kind || '')}</td><td>${esc(l.channel || '')}</td><td class="num">${fmtBDT(l.spend)}</td><td class="num">${fmtBDT(l.effort || 0)}</td><td class="num">${mo}</td><td class="num">${fmtBDT(cost / mo)}</td><td class="num">${fmtBDT(l.revenue)}</td><td class="num">${num(l.revenue) > 0 && cost > 0 ? pctS((num(l.revenue) * c.gp - cost) / cost * 100) : '—'}</td><td>${esc(l.how || '')}</td><td>${l.evidence ? linkify(l.evidence) : ''}</td></tr>`; }).join('')}
      </tbody></table></div>` : ''}
      ${run.length ? `<p class="small mt-8"><b>Still running from earlier months:</b> ${run.map(r => esc(r.activity) + ' (' + fmtBDT(r.per_month) + ' a month)').join(' · ')}</p>` : ''}
      <p class="small mt-8">Detailed ROMI sheet: ${x.romi_link ? linkify(x.romi_link) : '<span class="muted">not attached yet</span>'}</p>`;
  }

  /* ---------- one submission, for the sign-off person and the submitter ---------- */
  async function viewBatch(batchId, so) {
    const r = await cloud.sb.from('mlr_reports').select('*').eq('batch_id', batchId).order('sbu');
    if (r.error) { toast('Could not open the report: ' + errMsg(r.error), 'danger'); return; }
    const rows = r.data || [];
    if (!rows.length) { toast('You cannot see this report, or it no longer exists.', 'warning'); return; }
    if (!M.sbus.length) { try { await loadBase(); } catch (e) { /* labels only */ } }
    const f = rows[0];
    so = so || (orders.so || []).find(x => x.id === f.signoff_id) || null;
    if (f.gate === 'offline') { try { await loadCalc(f.month); } catch (e) { M.calc = []; } }
    M.formMonth = f.month;
    const mine = f.submitted_by === cloud.me.enroll && f.status !== 'rejected';
    const canDecide = so && so.signoff_enroll === cloud.me.enroll && so.decision === 'pending';
    const tot = rows.reduce((a, x) => a + +x.revenue, 0), sp = rows.reduce((a, x) => a + +x.spend, 0);
    $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal lg" role="dialog" aria-modal="true" style="width:min(1100px,100%)">
      <div class="modal-head"><div><h2>Marketing Led Revenue — ${esc(monthLabel(f.month))}</h2>
        <p>${esc(GATES[f.gate].label)} · sent by ${esc(nameOfEnroll(f.submitted_by))} ${esc(fmtStamp(f.submitted_at))}${f.late ? ' · late' : ''}${f.round ? ' · resubmission ' + f.round : ''} · ${esc((DECISIONS[f.status] || {}).label || f.status)}</p></div>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <div class="modal-body" style="overflow:auto;max-height:calc(92vh - 150px)">
        <div class="stat-grid">${f.gate === 'offline' ? (() => {
          const cs = rows.map(x => { const c = calcOffline({ sbu: x.sbu, total_sales: x.total_sales, gp_pct: x.gp_pct, method: x.method, method_value: x.method_value, lines: x.lines || [] }); return { cost: c.cost, profit: num(x.revenue) * c.gp }; });
          const cost = cs.reduce((a, c) => a + c.cost, 0), profit = cs.reduce((a, c) => a + c.profit, 0);
          return statCard('Offline gate revenue', fmtBDT(tot) + ' BDT', rows.length + ' SBU(s), calculated') + statCard('Cost this month', fmtBDT(cost) + ' BDT', 'campaign cost spread over the months it works')
            + statCard('ROMI', cost > 0 ? pctS((profit - cost) / cost * 100) : '—', 'gross profit vs this month\'s cost');
        })() : statCard('Revenue', fmtBDT(tot) + ' BDT', rows.length + ' SBU(s)') + statCard('Activity spend', fmtBDT(sp) + ' BDT', sp > 0 ? (tot / sp).toFixed(1) + '× revenue per taka' : '')}</div>
        ${f.decision_note ? `<p class="small mt-12"><b>Comment:</b> ${esc(f.decision_note)}</p>` : ''}
        ${rows.map(x => `<div class="card mt-12" style="padding:14px"><h3 style="margin:0 0 6px">${esc(sbuLabel(x.sbu))} — ${fmtBDT(x.revenue)} BDT</h3>
          ${x.gate === 'offline' ? offlineView(x) : `
          ${x.no_revenue ? '<p class="small">No marketing-led revenue this month.</p>' : ''}
          ${(x.lines || []).length ? `<div class="table-wrap flat"><table class="data-table"><thead><tr><th>Activity</th><th>Channel</th><th class="num">Spend</th><th class="num">Revenue</th><th>How traced</th><th>Evidence</th></tr></thead><tbody>
            ${x.lines.map(l => `<tr><td>${esc(l.activity)}</td><td>${esc(l.channel || '')}</td><td class="num">${fmtBDT(l.spend)}</td><td class="num">${fmtBDT(l.revenue)}</td><td>${esc(l.how || '')}</td><td>${l.evidence ? linkify(l.evidence) : ''}</td></tr>`).join('')}
          </tbody></table></div>` : ''}`}
          ${x.notes ? `<p class="small mt-8">Notes: ${esc(x.notes)}</p>` : ''}</div>`).join('')}
      </div>
      <div class="modal-foot">${canDecide ? `<button type="button" class="btn sm danger-hover" data-action="mlr-decide" data-decision="rejected" data-id="${esc(so.id)}">Reject</button>
        <button type="button" class="btn sm" data-action="mlr-decide" data-decision="revision" data-id="${esc(so.id)}">Revision</button>
        <button type="button" class="btn primary sm" data-action="mlr-decide" data-decision="approved" data-id="${esc(so.id)}">Approve</button>`
        : (mine && f.gate === 'offline' ? `<button type="button" class="btn sm" data-action="mlr-link" data-batch="${esc(f.batch_id)}">${f.romi_link ? 'Change' : 'Add'} ROMI sheet link</button>` : '') + '<button type="button" class="btn" data-action="close-modal">Close</button>'}</div>
    </div></div>`;
    document.body.classList.add('modal-open');
    modalState = { fields: [], onCancel: null };
  }

  /* ---------- the page ---------- */
  function monthOptions() {
    const out = [], t = dhakaToday();
    for (let i = 1; i <= 13; i++) { const d = new Date(t.y, t.m - i, 1); const iso = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-01'; if (iso >= '2026-11-01') out.push(iso); }
    return out;
  }
  function renderPage() {
    if (!on()) return pageHead('Performance', 'Marketing Led Revenue', '', '') + emptyState('chart', 'Sign in to see Marketing Led Revenue', 'This page works with the shared database.');
    if (M.loadedFor !== (M.month || reportMonth())) {
      if (!M.busy) {
        M.busy = true;
        loadBase().then(() => loadMonth(M.month || reportMonth())).catch(e => { M.err = errMsg(e); })
          .finally(() => { M.busy = false; if (ui.view === 'mlr') renderView(); });
      }
      return pageHead('Performance', 'Marketing Led Revenue', '', '') + (M.err ? emptyState('alert', 'Could not load', M.err) : '<p class="muted">Loading…</p>');
    }
    const month = M.month, gate = myGate(), rm = reportMonth();
    const canSeeFigures = M.status.some(x => x.revenue != null);
    const head = pageHead('Performance', 'Marketing Led Revenue',
      'Each brand\'s marketing-led revenue = Offline gate (Brand Custodians) + Digital gate + PR, reported per SBU by the 5th of the next month and signed off by the supervisor. Every employee\'s Marketing-Led Revenue KPI comes from these approved figures.',
      `<select id="mlrMonth" class="btn">${monthOptions().map(m => `<option value="${m}"${m === month ? ' selected' : ''}>${esc(monthLabel(m))}</option>`).join('')}</select>
       ${gate && month === rm ? `<button type="button" class="btn primary" data-action="mlr-open">${icon('send', 15)}<span>Submit ${esc(GATES[gate].label)}</span></button>` : ''}
       <a class="btn" href="${ROMI_SHEET}" target="_blank" rel="noopener">${icon('external', 15)}<span>Detailed ROMI sheet</span></a>`);
    /* SBU × gate grid */
    const sbus = M.sbus.filter(s => M.status.some(x => x.sbu === s.sbu));
    const cell = (s, g) => {
      const x = M.status.find(r => r.sbu === s && r.gate === g);
      if (!x) return '<td class="muted small">n/a</td>';
      const fig = x.revenue != null ? `<div class="cell-sub">${fmtBDT(x.revenue)} BDT</div>` : '';
      const who = x.submitter ? `<div class="cell-sub">${esc(x.submitter)}${x.late ? ' · late' : ''}</div>` : '';
      const open = x.batch_id && x.revenue != null ? ` data-action="mlr-view" data-id="${esc(x.batch_id)}" style="cursor:pointer"` : '';
      return `<td${open}>${statusBadge(x.status)}${fig}${who}</td>`;
    };
    const sbuTotal = s => M.status.filter(x => x.sbu === s && x.status === 'approved' && x.revenue != null).reduce((a, x) => a + +x.revenue, 0);
    const all = M.status.filter(x => x.status !== 'missing').length, need = M.status.length, appr = M.status.filter(x => x.status === 'approved').length;
    const grand = M.status.filter(x => x.status === 'approved' && x.revenue != null).reduce((a, x) => a + +x.revenue, 0);
    const grid = `<div class="card mt-16"><div class="card-head"><div><h3>Who has reported — ${esc(monthLabel(month))}</h3>
        <p class="card-sub">${all} of ${need} reports sent, ${appr} approved. ${lateExempt(month) ? 'First month: reports are not marked late.' : 'Due ' + esc(deadlineLabel(month)) + '.'} ${canSeeFigures ? 'Click a report to see its activities and evidence.' : 'Figures are shown to the reporting team, approvers, Strategic Planning and management.'}</p></div></div>
      <div class="table-wrap flat"><table class="data-table"><thead><tr><th>SBU</th><th>Offline gate (Brand)</th><th>Digital gate</th><th>PR</th>${canSeeFigures ? '<th class="num">Approved total</th>' : ''}</tr></thead>
      <tbody>${sbus.map(s => `<tr><td><b>${esc(s.label)}</b></td>${cell(s.sbu, 'offline')}${cell(s.sbu, 'digital')}${cell(s.sbu, 'pr')}${canSeeFigures ? `<td class="num">${fmtBDT(sbuTotal(s.sbu))}</td>` : ''}</tr>`).join('')}
      ${canSeeFigures ? `<tr><td><b>All SBUs</b></td><td colspan="3"></td><td class="num"><b>${fmtBDT(grand)}</b></td></tr>` : ''}</tbody></table></div></div>`;
    /* KPI */
    const mineK = M.kpi.find(k => k.enroll === cloud.me.enroll);
    const kpiRows = M.kpi.map(k => `<tr><td><div class="cell-title">${esc(k.name)}</div><div class="cell-sub">${esc(FN_KEYS[k.function_key] || k.function_key)}</div></td>
      <td class="small">${esc(k.basis)}<div class="cell-sub">${esc((k.sbus || []).map(sbuLabel).join(', ') || 'No SBU mapped')}</div></td>
      <td class="num">${fmtBDT(k.actual)}<div class="cell-sub">${fmtCr(k.actual)}</div></td><td class="num">${+k.waiting ? fmtBDT(k.waiting) : '—'}</td>
      <td class="num">${k.target_crore != null ? (+k.target_crore).toFixed(2) + ' Cr' : '—'}</td>
      <td class="num">${k.achievement != null ? badge(k.achievement + '%', k.achievement >= 80 ? 'success' : k.achievement >= 50 ? 'warning' : 'danger') : '—'}</td></tr>`).join('');
    const kpi = `<div class="card mt-16"><div class="card-head"><div><h3>Marketing-Led Revenue KPI — ${esc(monthLabel(month))}</h3>
        <p class="card-sub">Brand: the full total of their brands. Digital and PR: only their own gate's revenue for their SBUs. Every other function: the full total of the SBUs they are responsible for. Approved figures only; “waiting” is sent but not yet approved.</p></div></div>
      ${M.kpi.length ? `<div class="table-wrap flat"><table class="data-table"><thead><tr><th>Person</th><th>Counts</th><th class="num">Achieved (BDT)</th><th class="num">Waiting</th><th class="num">Target</th><th class="num">Achievement</th></tr></thead><tbody>${kpiRows}</tbody></table></div>`
        : emptyState('target', 'No KPI to show', 'You have no Marketing-Led Revenue KPI, or no SBU is mapped to you yet.')}</div>`;
    const stats = mineK ? `<div class="stat-grid mt-16">${statCard('My Marketing-Led Revenue', fmtBDT(mineK.actual) + ' BDT', mineK.basis)}${statCard('Target', mineK.target_crore != null ? (+mineK.target_crore).toFixed(2) + ' Cr' : '—', monthLabel(month))}${statCard('Achievement', mineK.achievement != null ? mineK.achievement + '%' : '—', +mineK.waiting ? fmtBDT(mineK.waiting) + ' BDT waiting for sign-off' : 'approved figures', mineK.achievement >= 80 ? 'success' : mineK.achievement >= 50 ? 'warning' : 'danger')}</div>` : '';
    /* Offline gate ROMI (cost spread over the months each campaign keeps working) */
    const calc = M.calcFor === month ? M.calc : [];
    const tone = v => v === 'Profitable' ? 'success' : v === 'Break-even' || v === 'No marketing cost' || v === 'No report yet' ? 'neutral' : 'warning';
    const methodShort = { source: 'Customer source', share: 'Share from SP', baseline: 'Without marketing', traced: 'Traced only' };
    const romiCard = calc.length ? `<div class="card mt-16"><div class="card-head"><div><h3>Offline gate ROMI — ${esc(monthLabel(month))}</h3>
        <p class="card-sub">Worked out from the Brand Custodians' inputs: revenue = the larger of the method's estimate and the revenue traced to campaigns; cost = this month's share of every offline campaign still running (spend + staff effort ÷ months it keeps working); ROMI = (revenue × gross profit % − cost) ÷ cost. “Profitable” needs ${fmtBDT((M.settings || {}).profit_bar_pct == null ? 20 : M.settings.profit_bar_pct)}% or more.</p></div></div>
      <div class="table-wrap flat"><table class="data-table"><thead><tr><th>SBU</th><th>Method</th><th class="num">Total sales</th><th class="num">Estimate</th><th class="num">Traced</th><th class="num">Offline revenue</th><th class="num">Cost this month</th><th class="num">Gross profit</th><th class="num">ROMI</th><th>Verdict</th><th>ROMI sheet</th></tr></thead><tbody>
      ${calc.map(c => `<tr${c.report_id ? '' : ' class="muted"'}><td><b>${esc(c.label)}</b><div class="cell-sub">${c.status ? esc((DECISIONS[c.status] || {}).label || c.status) + (c.submitter ? ' · ' + esc(c.submitter) : '') : 'not reported'}</div></td>
        <td class="small">${esc(methodShort[c.method] || '—')}</td><td class="num">${fmtBDT(c.total_sales)}</td><td class="num">${fmtBDT(c.est_revenue)}</td><td class="num">${fmtBDT(c.traced_revenue)}</td>
        <td class="num"><b>${fmtBDT(c.revenue)}</b></td><td class="num">${fmtBDT(c.cost_month)}${+c.cost_carried ? `<div class="cell-sub">${fmtBDT(c.cost_carried)} from earlier campaigns</div>` : ''}</td>
        <td class="num">${fmtBDT(c.profit)}</td><td class="num">${c.romi == null ? '—' : esc(c.romi) + '%'}</td><td>${badge(c.verdict, tone(c.verdict))}</td>
        <td>${c.romi_link ? `<a href="${esc(c.romi_link)}" target="_blank" rel="noopener">Open</a>` : '<span class="muted small">—</span>'}</td></tr>`).join('')}
      </tbody></table></div></div>` : '';
    /* admin: coverage + export key */
    const admin = myRole() === 'admin' ? `<div class="card mt-16"><div class="card-head"><div><h3>Set-up (System Admin)</h3>
        <p class="card-sub">Who covers which SBU decides who may submit and what each person's KPI adds up. It was loaded from the KPI sheet's SBU Mapping tab.</p></div>
        <div style="display:flex;gap:8px"><button type="button" class="btn sm" data-action="mlr-cover">${icon('edit', 14)}<span>Edit coverage</span></button>
        <button type="button" class="btn sm" data-action="mlr-settings">${icon('settings', 14)}<span>Calculation settings</span></button>
        <button type="button" class="btn sm" data-action="mlr-key">${icon('shield', 14)}<span>Key for the Google ROMI sheet</span></button></div></div></div>` : '';
    return head + stats + grid + romiCard + kpi + admin;
  }

  async function editCoverage() {
    const people = cloud.roster.filter(e => e.active !== false).sort((a, b) => (a.function_key || '').localeCompare(b.function_key || '') || a.name.localeCompare(b.name));
    openFormModal({
      title: 'Who covers which SBU', subtitle: 'Pick a person, then tick their SBUs. Brand and Digital can submit only for SBUs ticked here; PR covers every SBU.',
      fields: [{ name: 'enroll', label: 'Person', type: 'select', full: true, required: true, options: [{ value: '', label: 'Choose…' }].concat(people.map(e => ({ value: e.enroll, label: e.name + ' — ' + (FN_KEYS[e.function_key] || '') }))) },
        { name: 'sbus', label: 'SBUs', type: 'checks', full: true, options: M.sbus.map(s => ({ name: s.sbu, label: s.label })) }],
      values: {}, submitLabel: 'Save coverage',
      onSubmit(v) {
        const want = Object.keys(v.sbus || {}).filter(k => v.sbus[k]);
        (async () => {
          const d = await cloud.sb.from('mlr_cover').delete().eq('enroll', v.enroll);
          if (d.error) { toast(errMsg(d.error), 'danger'); return; }
          if (want.length) { const ins = await cloud.sb.from('mlr_cover').insert(want.map(s => ({ enroll: v.enroll, sbu: s }))); if (ins.error) { toast(errMsg(ins.error), 'danger'); return; } }
          M.sbus = []; await loadBase(); await loadMonth(M.month || reportMonth());
          toast('Coverage saved for ' + nameOfEnroll(v.enroll) + '.', 'success'); renderView();
        })();
      }
    });
    const sel = $('#modalForm select[name=enroll]');
    if (sel) sel.addEventListener('change', () => {
      const have = M.cover.filter(c => c.enroll === sel.value).map(c => c.sbu);
      M.sbus.forEach(s => { const b = $('#modalForm input[name="sbus__' + s.sbu + '"]'); if (b) b.checked = have.indexOf(s.sbu) !== -1; });
    });
  }
  function editSettings() {
    const st = M.settings || { credit_pct: 60, profit_bar_pct: 20 };
    openFormModal({
      title: 'Calculation settings', subtitle: 'Used for the Offline gate (Brand Custodians), the same as the Google ROMI system\'s Settings tab.',
      fields: [{ name: 'credit_pct', label: 'Credit for sales from marketing customers (%) — “customer source” method', type: 'number', required: true, full: true },
        { name: 'profit_bar_pct', label: 'ROMI needed to call a result “Profitable” (%)', type: 'number', required: true, full: true }],
      values: { credit_pct: st.credit_pct, profit_bar_pct: st.profit_bar_pct }, submitLabel: 'Save settings',
      onSubmit(v) {
        (async () => {
          const r = await cloud.sb.from('mlr_settings').update({ credit_pct: +v.credit_pct, profit_bar_pct: +v.profit_bar_pct, updated_by: cloud.me.enroll, updated_at: new Date().toISOString() }).eq('id', 1).select();
          if (r.error || !(r.data || []).length) { toast(r.error ? errMsg(r.error) : 'Settings were not saved.', 'danger'); return; }
          M.settings = r.data[0]; M.loadedFor = ''; toast('Settings saved. New submissions use them.', 'success'); renderView();
        })();
      }
    });
  }
  function attachLink(batch) {
    openFormModal({
      title: 'Detailed ROMI sheet link', subtitle: 'The Google sheet with this month\'s detailed ROMI working. You can add or change it after submitting.',
      fields: [{ name: 'link', label: 'Link (https://…)', type: 'url', full: true, required: true }], values: {}, submitLabel: 'Save link',
      onSubmit(v) {
        (async () => {
          const r = await cloud.sb.rpc('mlr_set_link', { p_batch: batch, p_link: v.link });
          if (r.error) { toast(errMsg(r.error), 'danger'); return; }
          toast('ROMI sheet link saved.', 'success'); M.loadedFor = ''; if (ui.view === 'mlr') renderView();
        })();
      }
    });
  }
  function exportKey() {
    confirmDialog({
      title: 'New key for the Google ROMI sheet',
      message: 'This makes a new key that lets the Google ROMI sheet read the reports, and stops any older key working. The key is shown once: copy it into the sheet’s Apps Script (Project Settings → Script Properties → MMS_KEY).',
      confirmLabel: 'Make a new key',
      async onConfirm() {
        const a = new Uint8Array(24); crypto.getRandomValues(a);
        const key = 'mlr_' + Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
        const r = await cloud.sb.rpc('mlr_set_export_key', { p_key: key });
        if (r.error) { toast(errMsg(r.error), 'danger'); return; }
        $('#modalRoot').innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal" role="dialog" aria-modal="true">
          <div class="modal-head"><div><h2>Copy this key now</h2><p>It is not shown again.</p></div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
          <div class="modal-body"><input type="text" readonly value="${esc(key)}" style="width:100%;font-family:monospace" onclick="this.select()"></div>
          <div class="modal-foot"><button type="button" class="btn primary" data-action="close-modal">Done</button></div></div></div>`;
        document.body.classList.add('modal-open');
      }
    });
  }

  /* ---------- wiring into the app ---------- */
  VIEWS.mlr = { title: 'Marketing Led Revenue', render: renderPage };
  const home = NAV.find(g => g.section === 'Home');
  if (home && !home.items.some(i => i.view === 'mlr')) home.items.splice(Math.max(1, home.items.findIndex(i => i.view === 'people') + 1), 0, { view: 'mlr', label: 'Marketing Led Revenue', icon: 'trophy' });

  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="mlr-"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const a = el.dataset.action;
    if (a === 'mlr-open') openForm();
    else if (a === 'mlr-view') viewBatch(el.dataset.id);
    else if (a === 'mlr-cover') editCoverage();
    else if (a === 'mlr-key') exportKey();
    else if (a === 'mlr-settings') editSettings();
    else if (a === 'mlr-link') { closeModal(); attachLink(el.dataset.batch); }
    else if (a === 'mlr-decide') {
      const after = () => { M.loadedFor = ''; if (ui.view === 'mlr') renderView(); };
      if (el.dataset.decision === 'approved') signoffDecide([el.dataset.id], 'approved').then(() => { closeModal(); after(); });
      else { closeModal(); signoffDecideAsk([el.dataset.id], el.dataset.decision); setTimeout(after, 0); }
    }
  }, true);
  document.addEventListener('change', e => {
    if (e.target && e.target.id === 'mlrMonth') { M.month = e.target.value; M.loadedFor = ''; renderView(); }
  });

  /* called by the app */
  window.mlrOnStatus = function (c, prev, next, ds, after) {
    if (next !== 'done') return true;                     /* nothing to send for other statuses */
    calSetStatus(c, ds, prev); save(); renderView();      /* it becomes done when the report is sent */
    openForm();
    if (after) setTimeout(after, 0);
    return true;
  };
  window.mlrResubmit = function (x) { openForm({ prev: x }); };
  window.mlrViewBatch = viewBatch;
  window.mlrSoExtra = function (x, mode) {
    if (mode !== 'so' || String(x.cal_id || '').indexOf('mlr:') !== 0) return '';
    return `<button type="button" class="btn sm" data-action="mlr-view" data-id="${esc(String(x.cal_id).slice(4))}">View report</button>`;
  };
  window.mlrStart = async function () {
    if (!on() || isGuest()) return;
    try { await loadBase(); await loadMonth(reportMonth()); } catch (e) { return; }
    syncCalendarDone();
    if (!myGate() || M.shownPopup) return;
    if (typeof ordersLoad === 'function') { try { await ordersLoad(false); } catch (e) { /* ignore */ } }
    const rev = myRevisionItems();
    if (rev.length) { M.shownPopup = true; openForm({ prev: rev[0] }); return; }
    if (inWindow() && openSbus().length) { M.shownPopup = true; openForm(); }
  };
  if (typeof buildNav === 'function' && document.getElementById('nav') && document.getElementById('nav').children.length) buildNav();
})();
