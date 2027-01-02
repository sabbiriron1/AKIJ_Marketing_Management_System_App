/* ============================================================================
   MMS score — loaded after showcause.js, before maya.js.

   The score itself is worked out by perfLive in index.html: effectiveness (50) + efficiency (50).
   This file shows it and builds on it:
     - where the points were lost, and how to get more (page, home card, MAYA's alerts)
     - grace points from the supervisor, never above 100
     - the leaderboard (trophy at the top), the monthly top 10 and the yearly top 20, and their badges
     - the written rules on Governance → Points & Rewards
   Database: supabase/mms_score.sql. People who may see every score save the month's scores while they
   use the MMS (about once an hour); the month closes by itself after its KPI report closes.
   ============================================================================ */
(function () {
  'use strict';
  const X = window.SCORE = { board: {}, awards: null, live: {}, grace: {}, period: '', off: false, tab: 'month' };
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !isGuest() && !!cloud.sb && !X.off;
  const me = () => cloud.me.enroll;
  const r1 = v => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
  const MN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const ml = m => MN[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
  const now = () => todayISO().slice(0, 7);
  const add = (m, n) => { const t = +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1) + n; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); };
  const pl = (n, w) => n + ' ' + w + (n === 1 ? '' : /y$/.test(w) ? '' : 's');
  const acts = n => n + (n === 1 ? ' activity' : ' activities');
  const noSql = e => /could not find|schema cache/i.test(String(e && e.message));
  const call = async (fn, a) => { let r; try { r = await cloud.sb.rpc(fn, a); } catch (e) { r = { error: e }; } return r; };

  /* ---------- where the points are: each line has its points, what happened and what to do ---------- */
  const named = l => l.slice(0, 3).map(u => '“' + String(u.c.activity || 'Activity').slice(0, 60) + '” (' + fmtDate(u.ds) + ')').join(', ') + (l.length > 3 ? ' and ' + (l.length - 3) + ' more' : '');
  const uid = u => u.c.id + '@' + u.ds;
  function items(L) {
    const P = L.parts || {}, l = L.l, n = L.n, N = Math.max(1, L.N), v = k => (P[k] ? P[k].max / (k === 'completion' ? N + L.asgOpen : N) : 0), fix = [], wait = [], todo = [], lost = [], past = L.past;
    const F = (pts, t, d, go) => { if (pts > 0.04) fix.push({ pts, t, d, go }); };
    const Lo = (k, ids, pts, t, d) => { if (pts > 0.04) lost.push({ k, ids, pts, t, d }); };
    if (!L.start) return { fix, wait, todo, lost, each: 0 };
    const each = ['completion', 'ontime', 'evid', 'link', 'verified', 'rft'].reduce((a, k) => a + v(k), 0);
    const strict = L.strict, dead = strict ? l.late.length + l.lateDone.length : 0;
    const nextOne = l.open.length ? (strict ? 'Late work, or work marked Done on a later day, gives no points. Please still finish it. ' : 'The on-time points of a late activity do not come back. ') + 'Win points on the next ones: each of your ' + acts(l.open.length) + ' still ahead gives up to ' + r1(each) + ' points.' : (strict ? 'Late work, or work marked Done on a later day, gives no points. Please still finish it. ' : 'The on-time points of a late activity do not come back. ') + 'Plan useful new work and finish it on its day.';
    const lateV = v('evid') + v('link') + v('verified') + v('rft') + v('completion');
    if (!past) {
      if (!L.N) F(100 - L.base, 'Plan your work in the Calendar', 'You have no activities this month, so there is nothing to earn points from. Add your real work with an objective and a date.', 'calendar');
      else {
        if (!strict) F(l.late.length * lateV, 'Finish ' + acts(l.late.length) + ' that ' + (l.late.length === 1 ? 'is' : 'are') + ' late', named(l.late) + '. Mark done with an evidence link and an objective: ' + r1(lateV) + ' points each.', 'calendar');
        F(l.noEv.length * v('evid'), 'Add an evidence link to ' + acts(l.noEv.length), named(l.noEv) + '.' + (L.gate.on ? ' Until every done activity has a link, your score cannot pass ' + EVID_GATE_CAP + '.' : ''), 'calendar');
        F(l.untag.length * v('link') / 2, 'Choose an objective for ' + acts(l.untag.length), named(l.untag) + '. Work without Revenue, Market Share or Brand Equity gets half the points.', 'calendar');
        if (P.innov && !L.running) F(P.innov.fix, 'Finish the late Innovative work', 'These activities also give Innovation points.', 'calendar');
        else if (P.innov) F(P.innov.fix, 'Add ' + pl(Math.max(1, l.needIn), 'Innovative activity').replace(/activity$/, l.needIn > 1 ? 'activities' : 'activity'), 'Full Innovation points need 30% of your activities to be Innovative: a new idea, an improvement, an experiment.', 'calendar');
      }
      if (L.asgOpen && P.completion) F(L.asgOpen * v('completion'), 'Receive ' + pl(L.asgOpen, 'assigned task'), 'They wait in My Tasks. Receive each within 2 days, or the quick-response points go too.', 'tasks');
      if (P.resp) F(P.resp.fix, 'Answer ' + pl(l.respOpen, 'task or revision').replace('revisions', 'revisions') + ' in time', 'Receive a new task within 2 days. Send a revision again within 3 days.', 'tasks');
    }
    (l.kpi || []).forEach(k => {
      const q = P.kpi.max / l.kpiW, w = k.w * q, won = k.won * q, nm = k.code + ' ' + k.name;
      if (k.s === 'none') { if (past) Lo('kpi', ['kn' + k.code], w, 'KPI not reported: ' + nm, 'Report every KPI before its month closes.'); else if (w > 0.04) todo.push({ pts: w, t: 'Report the KPI ' + nm, d: 'Up to ' + r1(w) + ' points, when the target is reached and your supervisor approves it.', go: 'kpi/report' }); return; }
      if (k.s === 'back') F(won, 'Correct and send again the KPI ' + nm, 'Your supervisor sent it back.', 'kpi/report');
      if (k.s === 'wait') { if (past) Lo('kpi', ['kw' + k.code], won, 'KPI not approved in time: ' + nm, 'Send KPI reports early, so there is time to approve them.'); else if (won > 0.04) wait.push({ pts: won, t: 'KPI waiting for approval: ' + nm, d: 'Ask your supervisor to approve it in Notifications.' }); }
      if (w - won > 0.04) { if (past) Lo('kpi', ['ks' + k.code], w - won, 'KPI below target: ' + nm, 'Reached ' + Math.round(k.won / k.w * 100) + '% of it. Plan activities for this KPI early in the month.'); else todo.push({ pts: w - won, t: 'Raise the KPI ' + nm, d: 'Now at ' + Math.round(k.won / k.w * 100) + '% of its points. Report the new result before the month closes.', go: 'kpi/report' }); }
    });
    if (!past && l.wait > 0) wait.push({ pts: (P.verified ? P.verified.wait : 0) + (P.rft ? P.rft.wait : 0), t: acts(l.wait) + ' waiting for sign-off', d: 'These points come when the sign-off person approves. Remind them if it takes long.' });
    if (!past && l.open.length) todo.push({ pts: l.open.length * each, t: 'Do the ' + acts(l.open.length) + ' still ahead', d: 'Each gives up to ' + r1(each) + ' points: finished, on its day, with evidence and an objective, approved the first time.', go: 'calendar' });
    if (L.miss && L.running) todo.push({ pts: L.miss * each, t: 'Plan and finish ' + L.miss + ' more ' + (L.miss === 1 ? 'activity' : 'activities'), d: 'You have ' + acts(n) + ' this month. Your month is counted on at least ' + acts(L.N) + '. Each one gives up to ' + r1(each) + ' points.', go: 'calendar' });
    else if (L.miss) Lo('mi', ['mi'], L.miss * each, 'Too few activities: ' + n + ' of at least ' + L.N, 'Each missing activity counts as not done. Plan at least ' + PERF_MIN_ACTS + ' useful activities in a full month, and finish them on their day.');
    Lo('late', l.late.map(uid), l.late.length * (v('ontime') + (past || strict ? lateV : 0)), strict ? acts(l.late.length) + ' not finished on the date' : past ? acts(l.late.length) + ' not finished' : 'On-time points: ' + acts(l.late.length) + ' passed the date', named(l.late) + '. ' + (strict ? nextOne : past ? 'The month is closed. Move or finish work before its date next month.' : 'You can still win the other ' + r1(lateV) + ' points of each by finishing it. ' + nextOne));
    Lo('ld', l.lateDone.map(uid), l.lateDone.length * (v('ontime') + (strict ? lateV : 0)), (strict ? 'Late work: ' : 'On-time points: ') + acts(l.lateDone.length) + ' finished after the date', named(l.lateDone) + '. ' + nextOne);
    Lo('rv', Array.from({ length: l.rv }, (_, i) => 'r' + i), P.rft ? P.rft.lost - v('rft') * ((L.running ? 0 : L.miss) + dead + (past ? (strict ? 0 : l.late.length) + l.waitR : 0)) : 0, 'Right-first-time points: ' + pl(l.rv, 'revision') + ' asked', 'Read the sign-off note, and check the work against the brief before you mark the next one done.');
    Lo('rs', Array.from({ length: l.respLost }, (_, i) => 's' + i), P.resp ? P.resp.lost : 0, 'Quick-response points: ' + l.respLost + ' late ' + (l.respLost === 1 ? 'answer' : 'answers'), 'Open Notifications every morning. Receive tasks within 2 days and send revisions again within 3 days.');
    if (!L.running) Lo('in', ['in'], P.innov ? P.innov.lost : 0, 'Too little Innovative work', 'Plan 30% of your activities as Innovative.');
    if (past) {
      Lo('as', ['as'], L.asgOpen * v('completion'), pl(L.asgOpen, 'assigned task') + ' never received', 'Open My Tasks every morning and receive new tasks within 2 days.');
      Lo('ev', l.noEv.map(uid), l.noEv.length * v('evid'), 'No evidence link on ' + acts(l.noEv.length), named(l.noEv) + '. Add the link on the day you finish.');
      Lo('ut', l.untag.map(uid), l.untag.length * v('link') / 2, 'No objective on ' + acts(l.untag.length), named(l.untag) + '. Choose the objective when you plan the work.');
      Lo('ap', ['ap'], P.verified ? Math.max(0, P.verified.lost - ((strict ? dead : l.late.length) + L.miss) * v('verified')) + l.waitR * v('rft') : 0, 'Done work that was never approved', 'Remind the sign-off person before the month closes.');
    }
    if (L.gate.capped) F(L.gate.uncapped - EVID_GATE_CAP, 'Remove the evidence limit', 'Your work is worth ' + r1(L.gate.uncapped) + ', but the score stays at ' + EVID_GATE_CAP + ' until each done activity has an evidence link.', 'calendar');
    if (L.cut) Lo('cut', Array.from({ length: Math.round(L.cut / 5) }, (_, i) => 'c' + i), L.cut, 'Showcause: ' + pl(Math.round(L.cut / 5), 'showcause') + ' without a satisfactory defence', 'Answer every showcause before its deadline with facts and proof. If the decision changes to approved, the 5 points come back by themselves.');
    const by = (a, b) => b.pts - a.pts;
    return { fix: fix.sort(by), wait: wait.sort(by), todo: todo.sort(by), lost: lost.sort(by), each };
  }
  const sum4 = L => ['got', 'wait', 'fix', 'todo', 'lost'].reduce((o, k) => { o[k] = Object.keys(L.parts || {}).reduce((a, p) => a + L.parts[p][k], 0); return o; }, {});

  /* ---------- the progress bar: earned, waiting, can still get, lost ---------- */
  const BAR = [['got', 'Earned'], ['wait', 'Waiting for approval'], ['fix', 'Can win back now'], ['todo', 'Still ahead'], ['lost', 'Lost']];
  function bar(L, legend) {
    const s = sum4(L);
    return `<div class="sc-bar" role="img" aria-label="${esc(BAR.map(b => b[1] + ' ' + r1(s[b[0]])).join(', '))}">${BAR.map(b => s[b[0]] > 0.05 ? `<i class="${b[0]}" style="width:${s[b[0]].toFixed(2)}%" title="${esc(b[1] + ': ' + r1(s[b[0]]) + ' points')}"></i>` : '').join('')}</div>
      ${legend ? `<div class="sc-leg">${BAR.map(b => `<span><i class="${b[0]}"></i>${b[1]} <b>${r1(s[b[0]])}</b></span>`).join('')}</div>` : ''}`;
  }
  function homeHtml(L) {
    if (!L.start) return '';
    const it = items(L), f = it.fix[0], s = sum4(L);
    return `<div class="sc-home">${bar(L)}<p class="kpi-sub">${r1(s.got)} points earned · ${r1(s.wait + s.fix + s.todo)} can still be won · ${r1(s.lost + L.cut)} lost</p>
      ${f ? `<p class="kpi-sub"><b>Next step:</b> ${esc(f.t)} (+${r1(f.pts)}).</p>` : ''}<button type="button" class="btn sm" data-action="goto" data-view="kpi/score">How to get more points</button></div>`;
  }

  /* ---------- the full explanation of one person's month ---------- */
  const row = (i, sign, tone) => `<li><b class="sc-p ${tone}">${sign}${r1(i.pts)}</b><div><strong>${esc(i.t)}</strong><p>${esc(i.d)}</p></div>${i.go && i.own ? `<button type="button" class="btn sm" data-action="goto" data-view="${i.go}">Open</button>` : ''}</li>`;
  function coachHtml(L, o) {
    o = o || {}; const own = !!cloud.me && o.enroll === me();
    if (!L.start) return '<p class="muted small mt-12">Not signed up yet, so there is nothing to score.</p>';
    const it = items(L), P = L.parts, list = (l, sign, tone) => `<ul class="sc-list">${l.map(i => row(Object.assign({ own }, i), sign, tone)).join('')}</ul>`;
    const parts = (ps, name) => `<tr class="sc-gr"><td colspan="5"><b>${name}</b></td></tr>` + ps.map(p => { const q = P[p.key];
      return q ? `<tr><td><div class="cell-title">${esc(p.label)}</div><div class="cell-sub">${esc(p.how)}</div></td><td class="num"><b>${r1(q.got)}</b> / ${r1(q.max)}</td><td class="num">${r1(q.wait)}</td><td class="num">${r1(q.fix + q.todo)}</td><td class="num">${q.lost > 0.04 ? `<span class="sc-neg">−${r1(q.lost)}</span>` : '0'}</td></tr>`
        : `<tr><td><div class="cell-title">${esc(p.label)}</div><div class="cell-sub">Nothing to measure this month, so its points go to the other parts</div></td><td class="num muted" colspan="4">left out</td></tr>`; }).join('');
    const extra = [['Effectiveness + efficiency', L.base, L.gate.capped ? 'held at ' + EVID_GATE_CAP + ' by the evidence limit' : r1(L.eff) + ' + ' + r1(L.effi)], ['Grace points', L.grace, L.grace ? 'from ' + (nameOfEnroll(L.graceBy) || 'the supervisor') + (L.why ? ': ' + L.why : '') : 'none given'],
      ['Showcause points gained', L.gain, L.gain ? 'Strategic Planning, confirmed' : ''], ['Showcause points lost', -L.cut, L.cut ? '5 for each showcause without a satisfactory defence' : '']].filter((e, i) => i < 2 || e[1]);
    return `<div class="sc-coach mt-16">${bar(L, true)}
      <p class="sc-sum">${extra.map((e, i) => `<span>${i ? (e[1] < 0 ? '− ' : '+ ') : ''}${esc(e[0])} <b>${r1(Math.abs(e[1]))}</b>${e[2] ? ` <small>(${esc(e[2])})</small>` : ''}</span>`).join(' ')} <span>= <b>MMS score ${r1(L.composite)}</b></span></p>
      ${it.lost.length ? `<h3 class="mt-16">Where the points were lost</h3>${list(it.lost, '−', 'bad')}` : `<p class="mt-16">${icon('check', 15)} No points lost this month.</p>`}
      ${it.fix.length ? `<h3 class="mt-16">Win these points now</h3>${list(it.fix, '+', 'good')}` : ''}
      ${it.wait.length ? `<h3 class="mt-16">Waiting for approval</h3>${list(it.wait, '+', '')}` : ''}
      ${it.todo.length ? `<h3 class="mt-16">Still ahead this month</h3>${list(it.todo, '+', '')}` : ''}
      <h3 class="mt-16">How each part is counted</h3>
      <div class="table-wrap flat mt-8"><table class="data-table sc-parts"><thead><tr><th>Part</th><th class="num">Earned</th><th class="num">Waiting</th><th class="num">Can still get</th><th class="num">Lost</th></tr></thead><tbody>${parts(PERF_PARTS.eff, 'Effectiveness: did the work matter?')}${parts(PERF_PARTS.effi, 'Efficiency: was it done well and on time?')}</tbody></table></div>
      <p class="muted small mt-8">${L.past ? 'This month is closed.' : 'Points can change until ' + esc(L.l.last ? fmtDate(L.l.last) : 'the month closes') + '.'} The full rules are in <button type="button" class="pf-link" data-action="goto" data-view="governance/points">Points &amp; Rewards</button>.</p></div>`;
  }

  /* ---------- the signed-in person's own month ---------- */
  async function mine(month, force) {
    const c = X.live[month], who = me();
    if (c && c.who === who && !force && Date.now() - c.at < 60000) return c.live;
    const p = perfPeriod(month), own = cloud.viewing === cloud.me.name;
    const [ex, ss, ls, cs] = await Promise.all([perfExtra(month, force), call('perf_stats', { p_from: p.from, p_to: p.to }),
      cloud.sb.from('leave_requests').select('enroll,from_date,to_date,status').eq('status', 'approved').eq('enroll', who).lte('from_date', p.to).gte('to_date', p.from),
      own ? null : cloud.sb.from('employee_state').select('data').eq('enroll', who).limit(1)]);
    if (ss.error) throw ss.error;
    if (cs && cs.error) throw cs.error;
    const st = Object.assign({}, (ss.data || []).find(x => x.enroll === who), { x: ex[who] || null }), cal = own ? state.calendar : (((cs.data || [])[0] || {}).data || {}).calendar || [];
    const start = cloud.me.joined_on || (rosterBy('enroll', who) || {}).joined_on || '';
    const live = perfLive(cal || [], st, p, cloud.me.name, start, leaveSetOf(who, (!ls.error && ls.data) || []));
    X.live[month] = { at: Date.now(), who, live };
    return live;
  }
  /* My KPIs → MMS score */
  const PG = { month: '', busy: false, err: '', key: '', year: null };
  function repaint() { if (ui.view === 'kpi' && ui.tabs.kpi === 'score' && !document.body.classList.contains('modal-open')) renderView(); }
  function monthsOpen() { const b = X.board[now()], f = b && b.data.months && b.data.months.length ? b.data.months : [now(), add(now(), -1)]; return f.slice(0, 12); }
  async function loadPage(m) {
    PG.month = m || PG.month || now(); PG.busy = true; PG.err = ''; PG.key = me() + PG.month;
    try { await loadBoard(now()); await loadBoard(PG.month); await mine(PG.month); await loadGrace(PG.month); if (!PG.year) { PG.year = []; PG.year = await Promise.all(monthsOpen().map(async x => { const L = await mine(x), b = await loadBoard(x); return { m: x, L: b && b.closed && b.me ? { eff: +b.me.eff, effi: +b.me.effi, composite: +b.me.total, scored: true } : L }; })); } } catch (e) { PG.err = e.message || 'Could not work out your score.'; }
    PG.busy = false; repaint();
  }
  function pageHtml() {
    const m = PG.month || now(), c = X.live[m], L = c && c.who === me() ? c.live : null;
    if (!PG.busy && (PG.key !== me() + m || !L) && !PG.err) setTimeout(() => loadPage(m), 0);
    if (PG.err) return `<div class="callout">${icon('alert', 18)}<div>${esc(PG.err)} <button type="button" class="btn sm" data-action="sc-reload">Try again</button></div></div>`;
    const pick = `<div class="toolbar"><select class="input filter-select" id="scMonth" aria-label="Month">${monthsOpen().concat(monthsOpen().indexOf(m) === -1 ? [m] : []).map(x => `<option value="${x}"${x === m ? ' selected' : ''}>${esc(ml(x))}</option>`).join('')}</select>
      <button type="button" class="btn" data-action="sc-reload">${icon('activity', 15)}<span>Refresh</span></button><button type="button" class="btn" data-action="sc-board">${icon('trophy', 15)}<span>Leaderboard</span></button></div>`;
    if (!L) return pick + '<p class="muted">Working out your MMS score…</p>';
    const B = X.board[m] && X.board[m].data, F = B && B.closed && B.me ? { composite: +B.me.total, eff: +B.me.eff, effi: +B.me.effi, scored: true, past: true } : L, b = perfBand(F.composite, m), y = (PG.year || []).filter(x => x.L.scored);
    return `${pick}${PERFX.off ? `<div class="callout mt-12">${icon('alert', 18)}<div>KPI achievement, grace points and the leaderboard are not switched on yet: the System Admin runs supabase/mms_score.sql first.</div></div>` : ''}
      <div class="stat-grid mt-12">${statCard('MMS score', F.scored ? r1(F.composite) + ' / 100' : '—', F.scored ? b.label + (F.past ? ' · final' : ' so far') : 'Finish your first activity to start', !F.scored ? '' : b.tone === 'danger' ? 'danger' : b.tone === 'warning' ? 'warning' : 'success')}
        ${statCard('Effectiveness', F.scored ? r1(F.eff) + ' / 50' : '—', 'Did the work matter?')}${statCard('Efficiency', F.scored ? r1(F.effi) + ' / 50' : '—', 'Was it done well and on time?')}
        ${statCard('Place', B && B.me ? '#' + B.me.place + ' of ' + B.of : '—', B && B.me ? (B.closed ? 'final' : 'until now') : 'after the next count')}</div>
      <div class="card mt-16"><h3>${esc(ml(m))}: your points</h3><p class="card-sub">The month starts at 0. Each day’s work adds points.</p>${perfStrict(m) ? `<div class="callout mt-12">${icon('alert', 18)}<div><strong>Mark your work Done on the same day.</strong> ${esc(DONE_RULE)}</div></div>` : ''}${F !== L && Math.abs(F.composite - L.composite) >= 0.1 ? `<p class="callout mt-12">This month closed at ${r1(F.composite)}. Later changes in the Calendar no longer count, so the list below can differ a little.</p>` : ''}${coachHtml(L, { enroll: me() })}</div>
      ${y.length > 1 ? `<div class="card mt-16"><h3>Your months</h3><div class="table-wrap flat mt-8"><table class="data-table"><thead><tr><th>Month</th><th class="num">Effectiveness</th><th class="num">Efficiency</th><th class="num">MMS score</th></tr></thead><tbody>${y.map(x => `<tr><td>${esc(ml(x.m))}</td><td class="num">${r1(x.L.eff)}</td><td class="num">${r1(x.L.effi)}</td><td class="num"><b>${r1(x.L.composite)}</b></td></tr>`).join('')}</tbody></table></div></div>` : ''}
      ${graceHtml(m)}`;
  }

  /* ---------- grace points ---------- */
  async function loadGrace(m, force) {
    if (!on() || (X.grace[m] && !force)) return;
    const r = await call('score_team', { p_month: m + '-01' });
    if (!r.error) X.grace[m] = r.data || { people: [] };
  }
  function graceHtml(m) {
    const g = X.grace[m]; if (!g || !g.people || !g.people.length) return '';
    return `<div class="card mt-16" id="scGrace"><h3>Grace points for your team: ${esc(ml(m))}</h3><p class="card-sub">Extra points for good work the system cannot count. They can lift a score up to 100, never above. A person who has 100 cannot get any. ${g.closed ? 'This month is closed.' : 'You can change them until ' + esc(fmtDate(g.last_day)) + '.'}</p>
      <div class="table-wrap flat mt-8"><table class="data-table sc-grace"><thead><tr><th>Person</th><th class="num">Score now</th><th class="num">You can give</th><th>Grace points</th><th>Reason</th><th></th></tr></thead><tbody>
      ${g.people.map(p => { const room = Math.floor(+p.room * 10) / 10, no = g.closed || p.total == null || room <= 0;
        return `<tr data-en="${esc(p.enroll)}"><td><b>${esc(p.name)}</b></td><td class="num">${p.total == null ? '—' : r1(+p.total)}</td><td class="num">${p.total == null ? '—' : 'up to ' + r1(room)}</td>
        ${no ? `<td colspan="3" class="muted small">${g.closed ? (+p.grace ? r1(+p.grace) + ' given: ' + esc(p.reason || '') : 'none') : p.total == null ? 'No score yet this month' : 'Already 100: nothing can be added'}</td>`
          : `<td><input class="input" type="number" min="0" max="${room}" step="0.5" data-g="p" value="${+p.grace || ''}" aria-label="Grace points for ${esc(p.name)}"></td><td><input class="input" data-g="r" maxlength="500" value="${esc(p.reason || '')}" placeholder="Why?" aria-label="Reason"></td><td><button type="button" class="btn sm primary" data-action="sc-grace">Save</button></td>`}</tr>`; }).join('')}
      </tbody></table></div></div>`;
  }
  async function saveGrace(el) {
    const tr = el.closest('tr'), p = +tr.querySelector('[data-g=p]').value || 0, why = tr.querySelector('[data-g=r]').value.trim(), m = PG.month || now();
    if (p && why.length < 3) { toast('Write why you give these points.', 'warning'); return; }
    el.disabled = true;
    const r = await call('score_grace_save', { p_enroll: tr.dataset.en, p_month: m + '-01', p_points: p, p_reason: why });
    el.disabled = false;
    if (r.error) { toast(r.error.message || 'Could not save.', 'danger'); return; }
    toast(p ? 'Grace points saved.' : 'Grace points removed.', 'success');
    await loadGrace(m, true); perf.key = ''; repaint();
  }

  /* ---------- badges ---------- */
  const TIER = { month: [[1, 'Champion of the Month', '#f5b301', '#8a5b00'], [2, 'Silver Star', '#b9c3d0', '#4b5768'], [3, 'Bronze Star', '#d9925b', '#74401a'], [5, 'Rising Star', '#4f8df7', '#1c3f8f'], [10, 'Top 10 Performer', '#2fb584', '#0d5a3e']],
    year: [[1, 'Legend of the Year', '#f5b301', '#7b1fa2'], [2, 'Silver Laureate', '#b9c3d0', '#3a4a8c'], [3, 'Bronze Laureate', '#d9925b', '#7a2f1a'], [10, 'Elite 10', '#8b6cf0', '#3a2391'], [20, 'Top 20 Achiever', '#38b6c8', '#0e5763']] };
  const tier = (place, year) => TIER[year ? 'year' : 'month'].find(t => place <= t[0]);
  function medal(place, year, size) {
    const t = tier(place, year); if (!t) return '';
    const shape = year ? '<path d="M50 4l10 9 13-3 5 13 13 5-3 13 9 10-9 10 3 13-13 5-5 13-13-3-10 9-10-9-13 3-5-13-13-5 3-13-9-10 9-10-3-13 13-5 5-13 13 3z" transform="translate(4 2) scale(.92)"' : '<circle cx="50" cy="48" r="42"';
    return `<svg class="sc-medal" width="${size || 44}" height="${(size || 44) * 1.2}" viewBox="0 0 100 120" role="img" aria-label="${esc(t[1])}"><path d="M26 74 18 118l20-10 12 10 2-34zM74 74l8 44-20-10-12 10-2-34z" fill="${t[3]}"/>${shape} fill="${t[2]}" stroke="${t[3]}" stroke-width="4"/><circle cx="50" cy="48" r="29" fill="#fff" fill-opacity=".92"/><text x="50" y="59" text-anchor="middle" font-size="${place > 9 ? 27 : 32}" font-weight="800" fill="${t[3]}">${place}</text></svg>`;
  }
  const perName = p => (p.length === 4 ? 'Year ' + yLabel(p) : ml(p));
  const yLabel = y => { const b = X.board[now()], s = b && +b.data.year_start; return s && s !== 1 ? y + '-' + String(+y + 1).slice(-2) : y; };
  const wins = en => (X.awards || []).filter(a => a.enroll === en);
  function badgesHtml(en) {
    const l = wins(en); if (!l.length) return '';
    return `<div class="sc-badges">${l.map(a => { const y = a.period.length === 4; return `<span title="${esc(tier(a.place, y)[1] + ', ' + perName(a.period))}">${medal(a.place, y, 34)}<small>${esc(perName(a.period).replace(/^(\w{3})\w* /, '$1 '))}</small></span>`; }).join('')}</div>`;
  }

  /* ---------- the leaderboard ---------- */
  async function loadBoard(p, force) {
    const c = X.board[p]; if (!on() || (c && !force && Date.now() - c.at < 60000)) return c && c.data;
    const r = await call('score_board', { p_period: p });
    if (r.error) { if (noSql(r.error)) X.off = true; X.err = r.error.message || ''; return c && c.data; }
    X.board[p] = { at: Date.now(), data: r.data }; return r.data;
  }
  async function loadAwards() { const r = await call('score_awards'); if (!r.error) X.awards = r.data || []; X.awAt = Date.now(); }
  const yearsOf = d => { const s = +d.year_start || 1; return [...new Set((d.months || []).map(m => String(+m.slice(0, 4) - (+m.slice(5, 7) < s ? 1 : 0))))]; };
  function person(t, big) { return `<button type="button" class="pf-link" data-action="sc-person" data-id="${esc(t.enroll)}">${big ? avatarHtml(t.enroll, t.name) : ''}<span>${esc(t.name)}</span></button>`; }
  function boardBody() {
    const head = X.board[now()] && X.board[now()].data, d = X.board[X.period] && X.board[X.period].data;
    if (!head || !d) return X.err ? `<p>${esc(X.err)}</p>` : '<p class="muted">Loading the leaderboard…</p>';
    const year = X.period.length === 4, top = d.top || [], lim = year ? 20 : 10, opts = year ? yearsOf(head) : head.months;
    const pod = [top[1], top[0], top[2]], mine = d.me;
    const podium = top.length ? `<ol class="sc-podium">${pod.map((t, i) => t ? `<li class="p${[2, 1, 3][i]}">${medal(t.place, year, i === 1 ? 68 : 52)}${person(t, true)}<small>${esc(FN_KEYS[t.fn] || '')}</small><b>${r1(+t.total)}</b><em>${esc(tier(t.place, year)[1])}</em></li>` : '').join('')}</ol>` : '';
    const rest = top.slice(3).map((t, i) => `${i === lim - 3 ? `<li class="sc-cut">After the top ${lim}: shown only to you</li>` : ''}<li${t.enroll === me() ? ' class="me"' : ''}><span class="sc-no">${t.place <= lim ? medal(t.place, year, 26) : t.place}</span><div>${person(t)}<small>${esc(FN_KEYS[t.fn] || '')}</small></div>${year ? `<small>${t.months} month${t.months === 1 ? '' : 's'}</small>` : `<small class="sc-ee">${r1(+t.eff)} + ${r1(+t.effi)}</small>`}<b>${r1(+t.total)}</b></li>`).join('');
    return `<div class="sc-tools"><div class="sc-seg" role="tablist"><button type="button" role="tab" aria-selected="${!year}" class="${year ? '' : 'on'}" data-action="sc-tab" data-id="month">Month: top 10</button><button type="button" role="tab" aria-selected="${year}" class="${year ? 'on' : ''}" data-action="sc-tab" data-id="year">Year: top 20</button></div>
        <select class="input filter-select" id="scPeriod" aria-label="Period">${opts.map(o => `<option value="${o}"${o === X.period ? ' selected' : ''}>${esc(o.length === 4 ? 'Year ' + yLabel(o) : ml(o))}</option>`).join('')}</select></div>
      <p class="sc-state">${d.closed ? badge('Final result', 'success') : badge('Live: still changing', 'info')} <span class="muted small">${d.closed ? 'Winners keep their badges on their profile.' : year ? 'The sum of the closed months. Winners are final when the year’s last month closes.' : 'Winners are final after ' + esc(fmtDate(d.last_day)) + '.'}${d.at && !year ? ' Counted ' + esc(new Date(d.at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })) + '.' : ''}</span></p>
      ${top.length ? podium + (rest ? `<ol class="sc-rows">${rest}</ol>` : '') : emptyState('trophy', 'No scores yet', year ? 'The year fills up as its months close.' : 'The first scores appear when people finish work, after the next count.')}
      ${mine ? `<div class="sc-me"><b>Your place: #${mine.place} of ${d.of}</b><span>${r1(+mine.total)} points${mine.place > lim && top[lim - 1] ? ' · ' + r1(+top[lim - 1].total - +mine.total) + ' behind the top ' + lim : ''}</span><button type="button" class="btn sm primary" data-action="sc-go" data-id="kpi/score">How to get more points</button></div>` : ''}`;
  }
  function paint() {
    const root = $('#modalRoot'); if (!root) return;
    const b = $('#lbBody'); if (b) { b.innerHTML = boardBody(); return; }
    root.innerHTML = `<div class="modal-overlay" data-modal-overlay><div class="modal lg sc-modal" role="dialog" aria-modal="true" aria-labelledby="lbTitle"><div class="modal-head"><div><h2 id="lbTitle">${icon('trophy', 20)} Leaderboard</h2><p>${X.won ? esc(X.won) : 'Ranked by MMS score: effectiveness + efficiency'}</p></div><button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">${icon('close', 18)}</button></div>
      <div class="modal-body" id="lbBody">${boardBody()}</div><div class="modal-foot"><button type="button" class="btn" data-action="sc-go" data-id="governance/points">Rules and badges</button><button type="button" class="btn primary" data-action="close-modal">Close</button></div></div></div>`;
    document.body.classList.add('modal-open');
  }
  async function open(period, won) {
    if (!on()) { toast(X.off ? 'The leaderboard is not switched on yet: the System Admin runs supabase/mms_score.sql first.' : 'Sign in to see the leaderboard.', 'info'); return; }
    X.won = won || ''; X.period = period || X.period || now(); X.err = ''; paint();
    await loadBoard(now()); await loadBoard(X.period); if (X.awards === null) await loadAwards();
    if ($('#lbBody')) paint();
  }
  /* new winners: the board opens by itself, once for each person */
  function announce() {
    const m = (X.awards || []).filter(a => a.period.length === 7).map(a => a.period).sort().pop(), y = (X.awards || []).filter(a => a.period.length === 4).map(a => a.period).sort().pop();
    const key = 'mms.lb.seen.' + me(); let seen = {}; try { seen = JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) { /* show again */ }
    const p = y && !seen[y] && +y >= +now().slice(0, 4) - 1 ? y : m && !seen[m] && m >= add(now(), -2) ? m : '';
    const f = document.activeElement;
    if (!p || document.hidden || document.body.classList.contains('modal-open') || (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName))) return;
    seen[p] = 1; try { localStorage.setItem(key, JSON.stringify(seen)); } catch (e) { /* ignore */ }
    const w = wins(me()).find(a => a.period === p);
    open(p, (w ? 'Congratulations! You are #' + w.place + ', ' + tier(w.place, p.length === 4)[1] + '. ' : '') + 'The winners of ' + perName(p) + ' are final.');
  }

  /* ---------- counting: done quietly by the MMS of a person who may see every score ---------- */
  async function count(month) {
    const sc = perfScope(); if (!sc || !sc.all) return;
    const p = perfPeriod(month), ids = sc.people.map(e => e.enroll);
    const [ex, cs, ss, ls] = await Promise.all([perfExtra(month, true), cloud.sb.from('employee_state').select('enroll,data').in('enroll', ids), call('perf_stats', { p_from: p.from, p_to: p.to }),
      cloud.sb.from('leave_requests').select('enroll,from_date,to_date,status').eq('status', 'approved').lte('from_date', p.to).gte('to_date', p.from)]);
    if (cs.error || ss.error || ls.error || PERFX.off) return;
    const cal = {}, st = {}; (cs.data || []).forEach(x => { cal[x.enroll] = (x.data && x.data.calendar) || []; }); (ss.data || []).forEach(x => { st[x.enroll] = x; });
    const joined = sc.people.filter(e => e.joined_on); if (joined.filter(e => cal[e.enroll]).length < joined.length / 2) return;   /* not everything arrived: never save a wrong month */
    const rows = sc.people.filter(e => cal[e.enroll] && !isCbdoEntry(e)).map(e => ({ e, L: perfLive(cal[e.enroll], Object.assign({}, st[e.enroll], { x: ex[e.enroll] || null }), p, e.name, e.joined_on || '', leaveSetOf(e.enroll, ls.data || [])) }))
      .filter(x => x.L.scored).map(x => ({ enroll: x.e.enroll, eff: x.L.eff, effi: x.L.effi, base: x.L.base }));
    if (rows.length) await call('score_save', { p_month: month + '-01', p_rows: rows });
  }
  async function tick() {
    if (!on() || !cloud.ready || X.ticking) return;
    if (X.who !== me()) { X.who = me(); X.board = {}; X.awards = null; X.live = {}; X.grace = {}; X.next = Date.now() + 4000; X.period = ''; PG.key = ''; PG.year = null; PG.month = ''; }
    if (Date.now() < X.next) return;
    X.ticking = true; X.next = Date.now() + 10 * 60000;
    try {
      const d = await loadBoard(now(), true); if (!d) return;
      await loadAwards(); announce();
      if (d.calc && d.calc.length) {
        await new Promise(r => setTimeout(r, X.fast ? 50 : 3000 + Math.random() * 20000));   /* several people may be online: the first one counts */
        const again = await loadBoard(now(), true);
        for (const m of (again && again.calc) || []) await count(m);
        if (again && again.calc.length) { X.board = {}; await loadBoard(now(), true); await loadAwards(); announce(); }
      }
    } catch (e) { /* tried again in ten minutes */ } finally { X.ticking = false; }
  }

  /* ---------- MAYA: what was lost and how to win it back ---------- */
  const html = (l, sign) => l.map(i => `<b>${sign}${r1(i.pts)}</b> ${esc(i.t)}<br><span class="m-muted">${esc(i.d)}</span>`).join('<br>');
  function mayaText(L) {
    const it = items(L), s = sum4(L);
    return (it.lost.length ? `<p>🔻 <b>Where you lost points</b> (${r1(s.lost + L.cut)})</p><p>${html(it.lost.slice(0, 4), '−')}</p>` : '<p>✅ You have not lost any points this month.</p>')
      + (it.fix.length ? `<p>🔺 <b>Win these now</b></p><p>${html(it.fix.slice(0, 4), '+')}</p>` : '') + (it.todo.length ? `<p>📅 <b>Still ahead</b></p><p>${html(it.todo.slice(0, 3), '+')}</p>` : '');
  }
  const BN = '০১২৩৪৫৬৭৮৯', bn = v => String(v).replace(/\d/g, d => BN[d]);
  async function alerts(ctx) {
    if (!on()) return null;
    const cur = ctx.today.slice(0, 7), out = [], have = k => (window.MAYAALERTS ? MAYAALERTS.items : []).some(a => a.key === k);
    const go = { go: 'kpi/score', label: { en: 'See my points', bn: 'আমার পয়েন্ট দেখুন' } };
    for (const m of [add(cur, -1), cur]) {
      const L = await mine(m); if (!L.start || L.past || PERFX.off) continue;
      const it = items(L), key = 'mms.score.lost.' + me() + '.' + m; let seen = {}; try { seen = JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) { /* tell again */ }
      /* new losses since the last alert */
      const fresh = it.lost.map(g => { const ids = g.ids.filter(i => !seen[g.k + i]); return ids.length ? Object.assign({}, g, { pts: g.pts * ids.length / g.ids.length, neu: ids }) : null; }).filter(Boolean);
      const k1 = 'score:lost:' + m + ':' + ctx.today;
      if (fresh.length && !have(k1)) {
        const t = r1(fresh.reduce((a, g) => a + g.pts, 0)), body = html(fresh, '−') + (it.fix.length ? '<br><br><b>Win points back now:</b><br>' + html(it.fix.slice(0, 2), '+') : '');
        out.push({ key: k1, kind: 'score', title: { en: `You lost ${t} points in ${ml(m)}. Here is where, and how to gain again`, bn: `${ml(m)}-এ আপনি ${bn(t)} পয়েন্ট হারিয়েছেন। কোথায়, আর কীভাবে ফিরে পাবেন` }, body: { en: body, bn: body }, action: go });
        fresh.forEach(g => g.neu.forEach(i => { seen[g.k + i] = 1; })); try { localStorage.setItem(key, JSON.stringify(seen)); } catch (e) { /* ignore */ }
        X.say = { m, t, body };
      }
      /* a low score: once a week, with the three best steps */
      const s = sum4(L), base = s.got + s.wait + s.fix + s.lost, wk = perfWeekStart(ctx.today);
      if (it.fix.length && base >= 5 && (s.got + s.wait) / base < 0.65) { const body = html(it.fix.slice(0, 3), '+');
        out.push({ key: 'score:low:' + m + ':' + wk, kind: 'score', title: { en: `Your ${ml(m)} score is low (${r1(L.composite)}). Work on these first`, bn: `আপনার ${ml(m)} স্কোর কম (${bn(r1(L.composite))})। আগে এগুলো করুন` }, body: { en: body, bn: body }, action: go }); }
      if (L.grace) out.push({ key: 'score:grace:' + m + ':' + L.grace, kind: 'score', title: { en: `You got ${r1(L.grace)} grace points for ${ml(m)}`, bn: `${ml(m)}-এর জন্য ${bn(r1(L.grace))} গ্রেস পয়েন্ট পেয়েছেন` }, body: { en: esc((nameOfEnroll(L.graceBy) || '') + ': ' + L.why), bn: esc((nameOfEnroll(L.graceBy) || '') + ': ' + L.why) }, action: go });
      if (L.gain) out.push({ key: 'score:gain:' + m + ':' + L.gain, kind: 'score', title: { en: `Strategic Planning gained ${r1(L.gain)} showcause points in ${ml(m)}`, bn: `${ml(m)}-এ Strategic Planning ${bn(r1(L.gain))} শোকজ পয়েন্ট পেয়েছে` }, body: null, action: go });
    }
    wins(me()).filter(a => a.period >= add(cur, -3) || a.period.length === 4).forEach(a => out.push({ key: 'score:win:' + a.period, kind: 'score', title: { en: `🏆 You are #${a.place} of ${perName(a.period)}: ${tier(a.place, a.period.length === 4)[1]}`, bn: `🏆 ${perName(a.period)}-এ আপনি #${bn(a.place)}: ${tier(a.place, a.period.length === 4)[1]}` }, body: { en: 'The badge is on your profile. Congratulations!', bn: 'ব্যাজটি আপনার প্রোফাইলে আছে। অভিনন্দন!' }, action: go }));
    if (X.say) setTimeout(speak, 2500);
    return out;
  }
  /* MAYA opens and says it, once for each new loss, never while the person is typing */
  function speak() {
    const s = X.say, f = document.activeElement; if (!s || !window.MAYA || !MAYA.tell) return;
    if (document.body.classList.contains('modal-open') || (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName))) { clearTimeout(X.sayT); X.sayT = setTimeout(speak, 60000); return; }
    X.say = null;
    MAYA.tell(`<p>🔻 You lost <b>${s.t}</b> points in ${esc(ml(s.m))}.</p><p>${s.body}</p>`, [{ label: '📊 See all my points', run: () => { MAYA.close(); goto('kpi/score'); } }, { label: '🏆 Leaderboard', run: () => { MAYA.close(); open(now()); } }]);
  }

  /* ---------- Governance → Points & Rewards: the written rules ---------- */
  function policyHtml() {
    const how = { kpi: 'Reach the target of each KPI, report it on time and get it approved. Link calendar activities to the KPI early in the month.', link: 'Choose Revenue, Market Share or Brand Equity on every activity.', verified: 'Mark work done on the day, so the sign-off person can approve it soon.', innov: 'Plan about 3 of every 10 activities as Innovative.',
      completion: 'Plan what you can really finish, and mark each activity done.', ontime: 'Finish on or before the date. If the plan changes, change the date before it passes.', evid: 'Paste a link that opens: a file, photo, report or post.', rft: 'Check the work against the brief before you mark it done.', resp: 'Open Notifications every morning.' };
    const tb = (ps, t) => `<tr class="sc-gr"><td colspan="4"><b>${t}</b></td></tr>` + ps.map(p => `<tr><td class="cell-title">${esc(p.label)}</td><td class="num"><b>${p.max}</b></td><td>${esc(p.how)}</td><td>${esc(how[p.key] || '')}</td></tr>`).join('');
    const bd = (k, y) => TIER[k].map((t, i) => { const a = i ? TIER[k][i - 1][0] + 1 : 1; return `<li>${medal(a, y, 46)}<div><strong>${esc(t[1])}</strong><span>${a === t[0] ? 'Place ' + a : 'Places ' + a + ' to ' + t[0]}</span></div></li>`; }).join('');
    const ex = [['KPIs reach 80% of their weight', '25 × 80%', 20], ['18 of 20 activities have an objective and are done', '10 × 18 ÷ 20', 9], ['16 of 20 are approved', '10 × 16 ÷ 20', 8], ['6 of 20 are Innovative and done (30%)', '5 × 100%', 5], ['18 of 20 are done', '20 × 18 ÷ 20', 18], ['15 of 20 are on time', '15 × 15 ÷ 20', 11.25], ['18 of 20 have evidence', '5 × 18 ÷ 20', 4.5], ['14 of 20 approved the first time', '5 × 14 ÷ 20', 3.5], ['4 of 5 answers in time', '5 × 4 ÷ 5', 4]];
    const sum = (a, b) => ex.slice(a, b).reduce((t, e) => t + e[2], 0);
    const li = l => `<ul class="sc-rules">${l.map(t => `<li>${icon('check', 15)}<span>${t}</span></li>`).join('')}</ul>`;
    return `<div class="card policy-hero"><div class="eyebrow">Points and rewards policy</div><blockquote>One MMS score for everyone: Effectiveness (50) + Efficiency (50) = 100. It starts at 0 each month and grows with each day’s work.</blockquote></div>
      <div class="card mt-16"><h3>1. How the score is counted</h3><p class="card-sub">Every part is a share of the whole month’s work. With 20 activities in a month, one activity is 1/20 of each part.</p>
        <div class="table-wrap flat mt-8"><table class="data-table"><thead><tr><th>Part</th><th class="num">Points</th><th>How it is counted</th><th>How to get more</th></tr></thead><tbody>${tb(PERF_PARTS.eff, 'Effectiveness, 50 points: did the work matter?')}${tb(PERF_PARTS.effi, 'Efficiency, 50 points: was it done well and on time?')}</tbody></table></div>
        ${li([`<b>At least ${PERF_MIN_ACTS} activities:</b> a full month is counted on at least ${PERF_MIN_ACTS} activities. Someone who plans 5 and finishes 5 is counted as 5 of ${PERF_MIN_ACTS}. The number is smaller only for approved leave.`, '<b>No late work, from January 2027:</b> an activity finished after its date gives no points in any part. Changing the date after it has passed does not help: the first date stays the deadline.', '<b>Mark it Done on the same day:</b> “finished” means the day someone marks the activity Done in the MMS. Work finished on time but marked the next day counts as late.', '<b>No late start, from January 2027:</b> everyone is counted on the full month, from the first day, also someone who signs in for the first time in the middle of the month.', 'A part with nothing to measure (no KPI target, or no task to answer) is left out, and its points go to the other parts of the same 50.', 'Days on approved leave are not counted. Nothing before a person’s first sign-in is counted.', 'A daily routine is judged once a week, and only after it has been marked done at least once.', `<b>Evidence limit:</b> while any done activity has no evidence link, the score cannot pass ${EVID_GATE_CAP}.`, 'The CBDO’s score is the average of the department. The CBDO is not on the leaderboard.'])}</div>
      <div class="card mt-16"><h3>2. An example</h3><p class="card-sub">A sample employee with 20 activities, KPI targets and 5 tasks to answer.</p><div class="table-wrap flat mt-8"><table class="data-table"><thead><tr><th>What happened</th><th>Calculation</th><th class="num">Points</th></tr></thead><tbody>${ex.map(e => `<tr><td>${esc(e[0])}</td><td>${esc(e[1])}</td><td class="num">${e[2]}</td></tr>`).join('')}
        <tr class="sc-gr"><td colspan="2"><b>Effectiveness ${sum(0, 4)} + Efficiency ${sum(4, 9)} = MMS score</b></td><td class="num"><b>${sum(0, 9)}</b></td></tr></tbody></table></div></div>
      <div class="grid-2 mt-16"><div class="card"><h3>3. Losing points and winning them back</h3>${li(['<b>Late work:</b> from January 2027 all points of that activity are lost. Finish it anyway, and win points with the next activities. Until December 2026 only the on-time points were lost.', '<b>No evidence or no objective:</b> add it, and the points come back.', '<b>A revision:</b> the right-first-time points of that work are lost. Send it again within 3 days to keep the quick-response points.', '<b>KPI below target:</b> the missing part can still be raised until the month closes.', 'MAYA and the Notifications show each loss: where, how many points, and how to win points again. A low score gets the three best steps every week.'])}</div>
        <div class="card"><h3>4. Grace points from the supervisor</h3>${li(['A supervisor can add grace points for good work the system cannot count, with a written reason.', 'The score can reach 100, never more. A person who already has 100 cannot get any.', 'Nobody can give points to themself. The reason is shown to the employee, and each change is kept in the record.', 'Given on My KPIs → MMS score, until the month closes.'])}</div></div>
      <div class="grid-2 mt-16"><div class="card"><h3>5. Showcause points</h3>${li(['No reply by the deadline, or a rejected defence: the employee <b>loses 5 points</b> in the month the showcause was sent.', 'Every member of Strategic Planning <b>gains 5 points</b> in the same month, after the <b>CBDO</b> confirms it, or a <b>System Admin</b> who did not send the showcause or reject the defence.', 'If the defence is accepted later or the showcause is withdrawn, both the loss and the gain are reversed by themselves.', 'Nobody gains when the showcased person is in Strategic Planning.'])}</div>
        <div class="card"><h3>6. When a month closes</h3>${li(['A month closes by itself after the last day of its KPI report (normally the 26th of the next month).', 'While the month is running, a score under 50 shows as <b>Growing</b>, because the month is not finished.', 'Until the month closes the leaderboard is live and can change. After that, scores, places and badges never change.', 'When two people have the same score, the higher effectiveness + efficiency comes first, then the higher effectiveness.', 'Everyone sees the top 10 and top 20, and their own place. Other people’s places are seen only by Strategic Planning, the CBDO and management.'])}</div></div>
      <div class="card mt-16"><h3>7. Rewards</h3><p class="card-sub">Winners are announced to everyone, and the badge stays on the profile.</p><div class="grid-2"><div><h4 class="mt-12">Each month: top 10</h4><ul class="sc-tiers">${bd('month', false)}</ul></div><div><h4 class="mt-12">Each year: top 20</h4><p class="muted small">The sum of the year’s monthly scores. A year needs at least 3 closed months.</p><ul class="sc-tiers">${bd('year', true)}</ul></div></div>
        ${on() ? `<button type="button" class="btn primary mt-12" data-action="sc-board">${icon('trophy', 15)}<span>Open the leaderboard</span></button>` : ''}</div>`;
  }

  /* ---------- clicks ---------- */
  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="sc-"]') : null; if (!el) return;
    const a = el.dataset.action, id = el.dataset.id;
    if (a === 'sc-board') open(now());
    else if (a === 'sc-tab') { const h = X.board[now()]; X.period = id === 'year' ? (h ? yearsOf(h.data)[0] : now().slice(0, 4)) : now(); open(X.period, X.won); }
    else if (a === 'sc-go') { closeModal(); goto(id); }
    else if (a === 'sc-person') { closeModal(); if (typeof orgProfileModal === 'function') orgProfileModal(id); else { const b = document.createElement('button'); b.dataset.action = 'org-profile'; b.dataset.id = id; b.hidden = true; document.body.appendChild(b); b.click(); b.remove(); } }
    else if (a === 'sc-reload') { X.live = {}; X.grace = {}; X.board = {}; PERFX.by = {}; PG.year = null; PG.key = ''; PG.err = ''; renderView(); }
    else if (a === 'sc-grace') saveGrace(el);
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'scPeriod') open(e.target.value, X.won);
    else if (e.target.id === 'scMonth') { PG.key = ''; PG.month = e.target.value; renderView(); }
  });

  const css = document.createElement('style');
  css.textContent = `:root{--sc-got:#1f9d61;--sc-wait:#3b82f6;--sc-fix:#f0a318;--sc-todo:#b8c3d2;--sc-lost:#d64545}#lbBtn{--ic:#b7791f}
.sc-bar{display:flex;gap:2px;height:16px;border-radius:8px;overflow:hidden;background:var(--neutral-soft)}.sc-bar i{display:block;min-width:2px}.sc-bar .got,.sc-leg .got{background:var(--sc-got)}.sc-bar .wait,.sc-leg .wait{background:var(--sc-wait)}.sc-bar .fix,.sc-leg .fix{background:var(--sc-fix)}.sc-bar .todo,.sc-leg .todo{background:var(--sc-todo)}.sc-bar .lost,.sc-leg .lost{background:var(--sc-lost)}
.sc-leg{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:8px;font-size:var(--fs-sm)}.sc-leg span{display:inline-flex;align-items:center;gap:6px}.sc-leg i{width:10px;height:10px;border-radius:3px}.sc-home{margin-top:14px}.sc-home .kpi-sub{margin:6px 0}.sc-home .sc-bar{height:10px}
.sc-sum{display:flex;flex-wrap:wrap;gap:4px 12px;margin:14px 0 0}.sc-sum small{color:var(--text-2)}.sc-list{list-style:none;margin:8px 0 0;padding:0}.sc-list li{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid var(--border)}.sc-list li:first-child{border-top:0}.sc-list div{flex:1;min-width:0;overflow-wrap:anywhere}.sc-list p{margin:2px 0 0;font-size:var(--fs-sm);color:var(--text-2)}
.sc-p{flex:none;min-width:52px;text-align:center;padding:3px 8px;border-radius:8px;background:var(--neutral-soft);font-variant-numeric:tabular-nums}.sc-p.bad{background:var(--danger-soft);color:var(--danger)}.sc-p.good{background:var(--success-soft);color:var(--success)}.sc-neg{color:var(--danger);font-weight:600}.sc-gr td{background:var(--neutral-soft)}.sc-parts .num{white-space:nowrap}
.sc-grace .input{min-width:90px}.sc-grace [data-g=r]{min-width:180px}.sc-rules{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}.sc-rules li{display:flex;gap:8px}.sc-rules .icon{flex:none;color:var(--success);margin-top:3px}
.sc-tiers{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:10px}.sc-tiers li{display:flex;gap:12px;align-items:center}.sc-tiers div{display:flex;flex-direction:column}.sc-tiers span{color:var(--text-2);font-size:var(--fs-sm)}.sc-medal{flex:none;display:block}.sc-badges{display:flex;flex-wrap:wrap;gap:10px}.sc-badges span{display:flex;flex-direction:column;align-items:center}
.sc-modal h2{display:flex;gap:8px;align-items:center}.sc-tools{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between}.sc-seg{display:inline-flex;border:1px solid var(--border);border-radius:10px;overflow:hidden}.sc-seg button{border:0;background:none;color:inherit;font:inherit;padding:8px 14px;cursor:pointer}.sc-seg .on{background:var(--primary);color:#fff;font-weight:600}.sc-state{margin:12px 0}
.sc-podium{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1.15fr 1fr;gap:10px;align-items:end}.sc-podium li{display:flex;flex-direction:column;align-items:center;text-align:center;gap:4px;padding:14px 8px;border:1px solid var(--border);border-radius:14px;min-width:0;background:var(--surface)}.sc-podium .p1{padding-bottom:30px;border-color:#f5b301;background:color-mix(in srgb,#f5b301 9%,var(--surface))}.sc-podium .p2{padding-bottom:18px}.sc-podium li>b{font-size:24px;line-height:1.1}.sc-podium em{font-style:normal;font-size:var(--fs-sm);color:var(--text-2)}.sc-podium .pf-link{display:flex;flex-direction:column;align-items:center;gap:6px;font-weight:600;overflow-wrap:anywhere;text-align:center}.sc-podium small,.sc-rows small{color:var(--text-2)}
.sc-rows{list-style:none;margin:14px 0 0;padding:0}.sc-rows li{display:flex;gap:12px;align-items:center;padding:8px 10px;border-top:1px solid var(--border)}.sc-rows li>div{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start}.sc-rows .pf-link{text-align:left;font-weight:600}.sc-rows b{min-width:44px;text-align:right;font-variant-numeric:tabular-nums}.sc-rows .me{background:var(--primary-soft);border-radius:10px}.sc-no{width:30px;text-align:center}.sc-rows .sc-cut{justify-content:center;color:var(--text-2);font-size:var(--fs-sm)}
.sc-me{position:sticky;bottom:-1px;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;margin-top:14px;padding:12px 14px;border:1px solid var(--primary);border-radius:12px;background:var(--surface)}.sc-me span{flex:1;color:var(--text-2)}
@media(max-width:600px){.sc-me{position:static}.sc-podium{gap:6px}.sc-podium li{padding:10px 4px}.sc-podium li>b{font-size:20px}.sc-podium .pf-link{font-size:13px}.sc-ee{display:none}.sc-list li{flex-wrap:wrap}.sc-me span{flex-basis:100%;order:3}}`;
  document.head.appendChild(css);

  Object.assign(X, { on, items, bar, homeHtml, coachHtml, pageHtml, policyHtml, badgesHtml, medal, mine, open, tick, count, alerts, speak, mayaText, loadBoard, loadAwards, r1, ml, now });
})();
