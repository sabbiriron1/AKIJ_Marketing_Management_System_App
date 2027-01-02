/* =========================================================================
   Session Tracker — automatic work-hour logging for MMS.
   Loaded after the main app. Tracks sign-in sessions server-side via
   Supabase RPC calls. Admin dashboard shows time-wise reports per employee.

   How it works:
   • On sign-in → start_session_log RPC records the sign-in timestamp
   • Every 3 minutes → session_heartbeat updates last_seen_at; after the PC slept it asks for a new session
   • On sign-out / tab close → end_session_log closes the session
   • Stale sessions (no heartbeat for 10 min) auto-close server-side
   • Admin/oversight users see the Time Tracker tab in Admin Panel
   • Login = a sign-in more than 10 minutes after the last signal, so a refresh is not a new login
   • Working day = 8 hours of time (app.work_day_hours in session_tracker.sql)
   ========================================================================= */
(function () {
  'use strict';

  /* ---- state ---- */
  const TRK = window.TRACKER = {
    sid: null,          // current session ID from the database
    hbTimer: null,      // heartbeat interval
    who: '',            // the employee this session belongs to
    busy: false,
    ready: false,
    // admin view state
    adm: {
      rows: null, busy: false, err: '', month: '',
      detail: null, detailBusy: false, detailErr: '', detailEnroll: '', detailName: '',
      fn: '', q: ''
    }
  };

  const HB_INTERVAL = 3 * 60 * 1000;   // heartbeat every 3 min
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !!cloud.sb;

  /* ---- session lifecycle ---- */

  async function startTracking() {
    if (!on() || TRK.sid || TRK.busy) return;
    TRK.busy = true;
    const who = cloud.me && cloud.me.enroll;
    try {
      const ua = navigator.userAgent || '';
      const { data, error } = await cloud.sb.rpc('start_session_log', {
        p_user_agent: ua.slice(0, 300),
        p_ip_hint: ''   // server-side — we don't collect IP from client
      });
      if (error) throw error;
      TRK.sid = data;
      TRK.ready = true;
      TRK.who = who;
      // start heartbeat
      if (TRK.hbTimer) clearInterval(TRK.hbTimer);
      if (data) TRK.hbTimer = setInterval(heartbeat, HB_INTERVAL);
    } catch (e) { console.warn('[Tracker] start error:', e.message); TRK.retryAt = Date.now() + 60000; }
    TRK.busy = false;
  }

  async function heartbeat() {
    if (!on() || !TRK.sid || TRK.busy) return;
    const id = TRK.sid;
    try {
      const { data, error } = await cloud.sb.rpc('session_heartbeat', { p_id: id });
      if (error || TRK.sid !== id) return;
      if (data === 0) { TRK.sid = null; startTracking(); }      // the PC was asleep: the old session has ended
      else if (data > 0) TRK.sid = data;                        // the person's other tab holds the live session
    } catch (e) { /* silent */ }
  }

  async function endTracking() {
    if (!TRK.sid) return;
    const id = TRK.sid;
    TRK.sid = null;
    if (TRK.hbTimer) { clearInterval(TRK.hbTimer); TRK.hbTimer = null; }
    try {
      // Use sendBeacon for reliability on page unload
      if (navigator.sendBeacon && cloud.sb) {
        // Fall back to RPC — sendBeacon can't do Supabase RPC easily
        await cloud.sb.rpc('end_session_log', { p_id: id });
      } else if (cloud.sb) {
        await cloud.sb.rpc('end_session_log', { p_id: id });
      }
    } catch (e) { /* best-effort */ }
  }

  /* ---- wire into auth lifecycle ---- */

  // Look every few seconds who is signed in: start once for each person, and stop after a sign-out
  setInterval(() => {
    const me = on() && cloud.me ? cloud.me.enroll : '';
    if (TRK.who && TRK.who !== me) { TRK.sid = null; TRK.who = ''; TRK.retryAt = 0; if (TRK.hbTimer) { clearInterval(TRK.hbTimer); TRK.hbTimer = null; } }
    if (me && !TRK.who && !(TRK.retryAt > Date.now())) startTracking();
  }, 2000);

  // On page unload or sign-out
  window.addEventListener('beforeunload', () => {
    if (TRK.sid && cloud && cloud.sb) {
      // Synchronous attempt — may not complete but heartbeat server-side auto-closes
      try { navigator.sendBeacon && cloud.sb.rpc('end_session_log', { p_id: TRK.sid }); } catch (e) {}
    }
  });

  // Also listen for visibility changes — heartbeat when returning
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && on() && TRK.sid) heartbeat();
  });

  /* ==================================================================
     ADMIN: Time Tracker Dashboard
     ================================================================== */

  function isAdmin() {
    return on() && cloud.me && cloud.me.role === 'admin';
  }

  /* ---- helpers (use the main app's utilities) ---- */
  const refresh = () => { if (typeof ui !== 'undefined' && ui.view === 'admin' && activeTab('admin', 'process') === 'tracker') renderView(); };
  const FMT = {
    days: (m, h) => ((+m || 0) / 60 / (+h || 8)).toFixed(1),
    hrs: m => m == null ? '—' : (m / 60).toFixed(1) + 'h',
    hm: m => {
      if (m == null || isNaN(m)) return '—';
      m = Math.round(m);
      const h = Math.floor(m / 60), mn = m % 60;
      return h + 'h ' + (mn < 10 ? '0' : '') + mn + 'm';
    },
    date: d => {
      if (!d) return '—';
      const dt = new Date(d);
      return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    },
    time: d => {
      if (!d) return '—';
      const dt = new Date(d);
      return dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true });
    },
    datetime: d => {
      if (!d) return '—';
      return FMT.date(d) + ' ' + FMT.time(d);
    }
  };

  /* ---- data loading ---- */
  function currentMonth() {
    if (TRK.adm.month) return TRK.adm.month;
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  }
  function monthRange(ym) {
    const [y, m] = ym.split('-').map(Number);
    const from = new Date(y, m - 1, 1);
    const last = new Date(y, m, 0).getDate();
    return {
      from: ym + '-01',          // as text: toISOString() would give the day before in Bangladesh
      to: ym + '-' + String(last).padStart(2, '0'),
      label: from.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
    };
  }

  async function loadSummary() {
    if (!isAdmin()) return;
    const A = TRK.adm;
    A.busy = true; A.err = ''; A.rows = null; refresh();
    try {
      const r = monthRange(currentMonth());
      const { data, error } = await cloud.sb.rpc('session_summary', { p_from: r.from, p_to: r.to });
      if (error) throw error;
      A.rows = data || [];
    } catch (e) { A.err = e.message || 'Failed to load session data'; }
    A.busy = false; refresh();
  }

  async function loadDetail(enroll, name) {
    if (!isAdmin()) return;
    const A = TRK.adm;
    A.detailBusy = true; A.detailErr = ''; A.detail = null;
    A.detailEnroll = enroll; A.detailName = name; refresh();
    try {
      const r = monthRange(currentMonth());
      const { data, error } = await cloud.sb.rpc('session_daily', { p_enroll: enroll, p_from: r.from, p_to: r.to });
      if (error) throw error;
      A.detail = data || [];
    } catch (e) { A.detailErr = e.message || 'Failed to load detail'; }
    A.detailBusy = false; refresh();
  }

  /* ---- month navigation ---- */
  function monthOptions() {
    const opts = [];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      opts.push({ value: key, label: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) });
    }
    return opts;
  }

  /* ---- render: admin tab ---- */
  TRK.renderAdmin = function () {
    if (!isAdmin()) {
      return emptyState('shield', 'Admin access required', 'Only System Admins can view time tracking reports.');
    }

    const A = TRK.adm;
    if (!A.rows && !A.busy && !A.err) { loadSummary(); return loadingBox('Loading time tracking data…'); }
    if (A.busy) return loadingBox('Loading time tracking data…');
    if (A.err) return `<div class="callout" style="background:var(--danger-soft);color:var(--danger)">${icon('alert', 18)}<div>${esc(A.err)} <button type="button" class="btn sm" data-action="tracker-reload">Retry</button></div></div>`;

    // If showing employee detail
    if (A.detailEnroll) return renderDetail();

    const rows = A.rows || [];
    const fns = [...new Set(rows.map(r => r.function_key))].sort();
    const fnFilter = A.fn;
    const q = (A.q || '').toLowerCase();

    const filtered = rows.filter(r =>
      (!fnFilter || r.function_key === fnFilter) &&
      (!q || r.name.toLowerCase().includes(q) || r.enroll.toLowerCase().includes(q))
    );

    const totalHrs = filtered.reduce((s, r) => s + (+r.total_minutes || 0), 0);
    const sum = k => filtered.reduce((s, r) => s + (+r[k] || 0), 0);
    const counted = rows.length && rows[0].pc_logins != null;     // false until the new session_tracker.sql was run
    const dayH = counted ? +rows[0].day_hours : 8;
    const weekly = filtered.filter(r => +r.week_minutes > 0);
    const activePeople = filtered.filter(r => +r.total_minutes > 0).length;
    const r = monthRange(currentMonth());

    // Status bar color
    const statusColor = (mins) => {
      if (!mins || mins <= 0) return 'var(--danger)';
      const hrs = mins / 60;
      if (hrs < 4) return 'var(--warning)';
      return 'var(--success)';
    };

    const barWidth = (mins) => {
      const max = Math.max(...filtered.map(r => +r.total_minutes || 0), 1);
      return Math.round((mins / max) * 100);
    };

    return `
      <div class="card mt-16">
        <div class="card-head">
          <div>
            <h3>${icon('clock', 20)} Time Tracker</h3>
            <p class="card-sub">Work hours report — ${esc(r.label)}. Counted while people are signed in to the MMS. ${dayH} hours = 1 working day.</p>
          </div>
          <div class="btn-row">
            <select class="input" data-action="tracker-month" style="width:auto;min-width:160px">
              ${monthOptions().map(o => `<option value="${esc(o.value)}"${o.value === currentMonth() ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
            </select>
            <button type="button" class="btn sm" data-action="tracker-reload">${icon('activity', 14)}<span>Refresh</span></button>
            <button type="button" class="btn sm" data-action="tracker-export">${icon('download', 14)}<span>Export CSV</span></button>
          </div>
        </div>

        ${rows.length && !counted ? `<div class="callout mt-12">${icon('alert', 18)}<div>To see logins, average week and working days, run <b>supabase/session_tracker.sql</b> again in the Supabase SQL Editor.</div></div>` : ''}
        <!-- Summary Cards -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:16px 0">
          <div class="callout" style="background:var(--primary-soft)">
            <div style="font-size:24px;font-weight:700;color:var(--primary)">${activePeople}</div>
            <div style="font-size:12px;color:var(--text-2)">Active employees</div>
          </div>
          <div class="callout" style="background:var(--success-soft)">
            <div style="font-size:24px;font-weight:700;color:var(--success)">${FMT.hm(totalHrs)}</div>
            <div style="font-size:12px;color:var(--text-2)">Total time · ${FMT.days(totalHrs, dayH)} working days</div>
          </div>
          <div class="callout" style="background:var(--info-soft)">
            <div style="font-size:24px;font-weight:700;color:var(--info)">${sum(counted ? 'pc_logins' : 'session_count')}</div>
            <div style="font-size:12px;color:var(--text-2)">${counted ? 'PC logins' + (sum('phone_logins') ? ' · ' + sum('phone_logins') + ' on a phone' : '') : 'Total sessions'}</div>
          </div>
          <div class="callout" style="background:var(--purple-soft)">
            <div style="font-size:24px;font-weight:700;color:var(--purple)">${counted ? (weekly.length ? FMT.hm(sum('week_minutes') / weekly.length) : '—') : activePeople ? FMT.hm(totalHrs / activePeople) : '—'}</div>
            <div style="font-size:12px;color:var(--text-2)">${counted ? 'Average week per employee' : 'Avg per employee'}</div>
          </div>
        </div>

        <!-- Filters -->
        <div style="display:flex;gap:10px;margin:12px 0;flex-wrap:wrap;align-items:center">
          <div class="search-box">${icon('search', 16)}<input type="text" data-action="tracker-search" value="${esc(A.q || '')}" placeholder="Search by name or enroll…" autocomplete="off" style="border:0;background:transparent;outline:0;flex:1;font:inherit"></div>
          <select class="input" data-action="tracker-fn-filter" style="width:auto;min-width:140px">
            <option value="">All functions</option>
            ${fns.map(f => `<option value="${esc(f)}"${f === fnFilter ? ' selected' : ''}>${esc((typeof FN_KEYS !== 'undefined' && FN_KEYS[f]) || f)}</option>`).join('')}
          </select>
        </div>

        <!-- Table -->
        <div class="table-wrap"><table class="data-table">
          <thead><tr>
            <th>Employee</th>
            <th>Function</th>
            <th class="num">${counted ? 'PC logins' : 'Sessions'}</th>
            <th class="num">Total time</th>
            ${counted ? '<th class="num">Working days</th><th class="num">Average week</th>' : ''}
            <th style="min-width:70px">Usage</th>
            <th>First / last seen</th>
            <th></th>
          </tr></thead>
          <tbody>
            ${filtered.length ? filtered.map(r => {
              const mins = +r.total_minutes || 0;
              const fnLabel = (typeof FN_KEYS !== 'undefined' && FN_KEYS[r.function_key]) || r.function_key;
              return `<tr>
                <td><div class="cell-title">${esc(r.name)}</div><div class="cell-sub">${esc(r.enroll)}</div></td>
                <td>${esc(fnLabel)}</td>
                <td class="num">${counted ? (+r.pc_logins || 0) + (+r.phone_logins ? `<div class="cell-sub">+ ${+r.phone_logins} phone</div>` : '') : r.session_count || 0}</td>
                <td class="num" style="font-weight:600;color:${statusColor(mins)}">${FMT.hm(mins)}</td>
                ${counted ? `<td class="num">${FMT.days(mins, dayH)}<div class="cell-sub">signed in on ${+r.days_in || 0} day${+r.days_in === 1 ? '' : 's'}</div></td><td class="num">${FMT.hm(+r.week_minutes || 0)}</td>` : ''}
                <td><div style="background:var(--border);border-radius:4px;height:8px;overflow:hidden"><div style="width:${barWidth(mins)}%;height:100%;background:${statusColor(mins)};border-radius:4px;transition:width .3s"></div></div></td>
                <td><small>${FMT.datetime(r.first_seen)}<br>${FMT.datetime(r.last_seen)}</small></td>
                <td><button type="button" class="btn sm" data-action="tracker-detail" data-enroll="${esc(r.enroll)}" data-name="${esc(r.name)}">${icon('chart', 13)}<span>Detail</span></button></td>
              </tr>`;
            }).join('') : `<tr><td colspan="9">${emptyState('clock', 'No sessions recorded', 'Session data will appear here once employees start signing into MMS this month.')}</td></tr>`}
          </tbody>
        </table></div>
        ${counted ? `<p class="kpi-sub mt-12">A login is a sign-in more than 10 minutes after the last signal: a page refresh or a second tab is not a new login. The average week is the time of the last 4 weeks of this period divided by 4, or by fewer weeks for somebody who started later.</p>` : ''}
      </div>`;
  };

  /* ---- render: employee detail view ---- */
  function renderDetail() {
    const A = TRK.adm;
    const r = monthRange(currentMonth());

    if (A.detailBusy) return loadingBox('Loading daily breakdown for ' + esc(A.detailName) + '…');
    if (A.detailErr) return `<div class="callout" style="background:var(--danger-soft);color:var(--danger)">${icon('alert', 18)}<div>${esc(A.detailErr)}</div></div>`;

    const days = A.detail || [];
    const totalMins = days.reduce((s, d) => s + (+d.total_minutes || 0), 0);
    const counted = days.length && days[0].pc_logins != null;
    const logins = d => counted ? (+d.pc_logins || 0) + (+d.phone_logins || 0) : +d.sessions || 0, word = counted ? 'login' : 'session';
    const totalSessions = days.reduce((s, d) => s + logins(d), 0);
    const dayH = ((A.rows || [])[0] || {}).day_hours || 8;
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    return `
      <div class="card mt-16">
        <div class="card-head">
          <div>
            <h3>${icon('clock', 20)} ${esc(A.detailName)} — Daily Breakdown</h3>
            <p class="card-sub">${esc(r.label)} · ${esc(A.detailEnroll)} · signed in on ${days.length} day${days.length === 1 ? '' : 's'} · ${FMT.hm(totalMins)} = ${FMT.days(totalMins, dayH)} working days · ${totalSessions} ${word}${totalSessions === 1 ? '' : 's'}</p>
          </div>
          <div class="btn-row">
            <button type="button" class="btn sm" data-action="tracker-back">${icon('arrow-right', 14)} Back to summary</button>
          </div>
        </div>

        <!-- Daily heatmap bar chart -->
        <div style="margin:16px 0">
          ${days.map(d => {
            const mins = +d.total_minutes || 0;
            const max = Math.max(...days.map(x => +x.total_minutes || 0), 1);
            const pct = Math.round((mins / max) * 100);
            const dt = new Date(d.day + 'T00:00:00');
            const dayName = dayNames[dt.getDay()];
            const color = mins < 120 ? 'var(--danger)' : mins < 240 ? 'var(--warning)' : 'var(--success)';
            return `<div style="display:flex;align-items:center;gap:10px;margin:4px 0;font-size:13px">
              <span style="width:90px;text-align:right;color:var(--text-2)">${FMT.date(d.day)} <small>${dayName}</small></span>
              <div style="flex:1;background:var(--border);border-radius:4px;height:22px;overflow:hidden;position:relative">
                <div style="width:${pct}%;height:100%;background:${color};border-radius:4px;transition:width .3s"></div>
                <span style="position:absolute;left:8px;top:2px;font-size:11px;font-weight:600;color:${mins > 0 ? '#fff' : 'var(--text-3)'}">${FMT.hm(mins)}</span>
              </div>
              <span style="width:60px;font-size:12px;color:var(--text-3)">${logins(d)} ${word}${logins(d) !== 1 ? 's' : ''}</span>
            </div>`;
          }).join('') || `<p style="color:var(--text-3);text-align:center;padding:24px">No sessions recorded this month.</p>`}
        </div>

        <!-- Detail table -->
        <div class="table-wrap"><table class="data-table">
          <thead><tr>
            <th>Date</th>
            <th>Day</th>
            <th class="num">${counted ? 'Logins' : 'Sessions'}</th>
            <th class="num">Hours</th>
            <th>First Sign-in</th>
            <th>Last Activity</th>
          </tr></thead>
          <tbody>
            ${days.map(d => {
              const dt = new Date(d.day + 'T00:00:00');
              const mins = +d.total_minutes || 0;
              const color = mins < 120 ? 'var(--danger)' : mins < 240 ? 'var(--warning)' : 'var(--success)';
              return `<tr>
                <td>${FMT.date(d.day)}</td>
                <td>${dayNames[dt.getDay()]}</td>
                <td class="num">${logins(d)}${+d.phone_logins ? `<div class="cell-sub">${+d.phone_logins} on a phone</div>` : ''}</td>
                <td class="num" style="font-weight:600;color:${color}">${FMT.hm(mins)}</td>
                <td><small>${FMT.time(d.first_in)}</small></td>
                <td><small>${FMT.time(d.last_out)}</small></td>
              </tr>`;
            }).join('') || `<tr><td colspan="6">${emptyState('clock', 'No data', '')}</td></tr>`}
          </tbody>
        </table></div>
      </div>`;
  }

  /* ---- CSV export ---- */
  TRK.exportCSV = function () {
    const rows = TRK.adm.rows || [];
    let csv = 'Enroll,Name,Function,PC Logins,Phone Logins,Total Hours,Working Days,Days Signed In,Average Week Hours,First Seen,Last Seen\n';
    rows.forEach(r => {
      csv += [r.enroll, '"' + (r.name || '').replace(/"/g, '""') + '"', r.function_key,
        r.pc_logins == null ? r.session_count : r.pc_logins, r.phone_logins || 0, (r.total_minutes / 60).toFixed(2),
        (r.total_minutes / 60 / (+r.day_hours || 8)).toFixed(2), r.days_in == null ? '' : r.days_in, r.week_minutes == null ? '' : (r.week_minutes / 60).toFixed(2),
        r.first_seen || '', r.last_seen || ''].join(',') + '\n';
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'mms_time_tracker_' + currentMonth() + '.csv';
    a.click();
  };

  /* ---- event handling ---- */
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'tracker-reload') { loadSummary(); return; }
    if (action === 'tracker-export') { TRK.exportCSV(); return; }
    if (action === 'tracker-detail') {
      loadDetail(btn.dataset.enroll, btn.dataset.name);
      return;
    }
    if (action === 'tracker-back') {
      TRK.adm.detailEnroll = ''; TRK.adm.detail = null;
      refresh();
      return;
    }
  });

  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.action === 'tracker-month') {
      TRK.adm.month = el.value;
      TRK.adm.detailEnroll = '';
      TRK.adm.detail = null;
      loadSummary();
      return;
    }
    if (el.dataset.action === 'tracker-fn-filter') {
      TRK.adm.fn = el.value;
      refresh();
      return;
    }
  });

  document.addEventListener('input', e => {
    if (e.target.dataset.action === 'tracker-search') {
      TRK.adm.q = e.target.value;
      refresh();
    }
  });

  /* ---- helper: loading box (reuse main app's if available) ---- */
  function loadingBox(t) {
    return `<div class="card" style="padding:40px;text-align:center;color:var(--text-2)"><span class="kpim-spin" style="display:inline-block;margin-right:8px"></span>${esc(t)}</div>`;
  }

})();
