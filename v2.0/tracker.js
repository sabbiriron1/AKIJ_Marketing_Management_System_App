/* =========================================================================
   Session Tracker — automatic work-hour logging for MMS.
   Loaded after the main app. Tracks sign-in sessions server-side via
   Supabase RPC calls. Admin dashboard shows time-wise reports per employee.

   How it works:
   • On sign-in → start_session_log RPC records the sign-in timestamp
   • Every 3 minutes → session_heartbeat updates last_seen_at
   • On sign-out / tab close → end_session_log closes the session
   • Stale sessions (no heartbeat for 10 min) auto-close server-side
   • Admin/oversight users see the Time Tracker tab in Admin Panel
   ========================================================================= */
(function () {
  'use strict';

  /* ---- state ---- */
  const TRK = window.TRACKER = {
    sid: null,          // current session ID from the database
    hbTimer: null,      // heartbeat interval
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
    if (!on() || TRK.sid) return;
    try {
      const ua = navigator.userAgent || '';
      const { data, error } = await cloud.sb.rpc('start_session_log', {
        p_user_agent: ua.slice(0, 300),
        p_ip_hint: ''   // server-side — we don't collect IP from client
      });
      if (error) { console.warn('[Tracker] start error:', error.message); return; }
      TRK.sid = data;
      TRK.ready = true;
      // start heartbeat
      if (TRK.hbTimer) clearInterval(TRK.hbTimer);
      TRK.hbTimer = setInterval(heartbeat, HB_INTERVAL);
    } catch (e) { console.warn('[Tracker]', e.message); }
  }

  async function heartbeat() {
    if (!on() || !TRK.sid) return;
    try {
      await cloud.sb.rpc('session_heartbeat', { p_id: TRK.sid });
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

  // Hook: when the cloud session starts (after sign-in), begin tracking
  const origStart = typeof cloud !== 'undefined' && cloud.startSession;
  if (typeof cloud !== 'undefined') {
    const _origOnAuth = cloud.sb ? null : 'deferred';
    // Poll until cloud is ready, then start
    const tryStart = () => {
      if (on() && cloud.me && !TRK.sid) {
        startTracking();
      } else if (!TRK.sid) {
        setTimeout(tryStart, 2000);
      }
    };
    // Start after a short delay to let cloud.me populate
    setTimeout(tryStart, 1500);
  }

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
    hrs: m => m == null ? '—' : (m / 60).toFixed(1) + 'h',
    hm: m => {
      if (m == null || isNaN(m)) return '—';
      const h = Math.floor(m / 60), mn = Math.round(m % 60);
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
    const to = new Date(y, m, 0); // last day
    return {
      from: from.toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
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
            <p class="card-sub">Work hours report — ${esc(r.label)}. Sessions are tracked automatically when employees sign into MMS.</p>
          </div>
          <div class="btn-row">
            <select class="input" data-action="tracker-month" style="width:auto;min-width:160px">
              ${monthOptions().map(o => `<option value="${esc(o.value)}"${o.value === currentMonth() ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
            </select>
            <button type="button" class="btn sm" data-action="tracker-reload">${icon('activity', 14)}<span>Refresh</span></button>
            <button type="button" class="btn sm" data-action="tracker-export">${icon('download', 14)}<span>Export CSV</span></button>
          </div>
        </div>

        <!-- Summary Cards -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:16px 0">
          <div class="callout" style="background:var(--primary-soft)">
            <div style="font-size:24px;font-weight:700;color:var(--primary)">${activePeople}</div>
            <div style="font-size:12px;color:var(--text-2)">Active employees</div>
          </div>
          <div class="callout" style="background:var(--success-soft)">
            <div style="font-size:24px;font-weight:700;color:var(--success)">${FMT.hm(totalHrs)}</div>
            <div style="font-size:12px;color:var(--text-2)">Total hours logged</div>
          </div>
          <div class="callout" style="background:var(--info-soft)">
            <div style="font-size:24px;font-weight:700;color:var(--info)">${filtered.reduce((s, r) => s + (+r.session_count || 0), 0)}</div>
            <div style="font-size:12px;color:var(--text-2)">Total sessions</div>
          </div>
          <div class="callout" style="background:var(--purple-soft)">
            <div style="font-size:24px;font-weight:700;color:var(--purple)">${activePeople ? FMT.hm(totalHrs / activePeople) : '—'}</div>
            <div style="font-size:12px;color:var(--text-2)">Avg per employee</div>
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
            <th class="num">Sessions</th>
            <th class="num">Total Hours</th>
            <th style="min-width:160px">Usage</th>
            <th>First Seen</th>
            <th>Last Seen</th>
            <th></th>
          </tr></thead>
          <tbody>
            ${filtered.length ? filtered.map(r => {
              const mins = +r.total_minutes || 0;
              const fnLabel = (typeof FN_KEYS !== 'undefined' && FN_KEYS[r.function_key]) || r.function_key;
              return `<tr>
                <td><div class="cell-title">${esc(r.name)}</div><div class="cell-sub">${esc(r.enroll)}</div></td>
                <td>${esc(fnLabel)}</td>
                <td class="num">${r.session_count || 0}</td>
                <td class="num" style="font-weight:600;color:${statusColor(mins)}">${FMT.hm(mins)}</td>
                <td><div style="background:var(--border);border-radius:4px;height:8px;overflow:hidden"><div style="width:${barWidth(mins)}%;height:100%;background:${statusColor(mins)};border-radius:4px;transition:width .3s"></div></div></td>
                <td><small>${FMT.datetime(r.first_seen)}</small></td>
                <td><small>${FMT.datetime(r.last_seen)}</small></td>
                <td><button type="button" class="btn sm" data-action="tracker-detail" data-enroll="${esc(r.enroll)}" data-name="${esc(r.name)}">${icon('chart', 13)}<span>Detail</span></button></td>
              </tr>`;
            }).join('') : `<tr><td colspan="8">${emptyState('clock', 'No sessions recorded', 'Session data will appear here once employees start signing into MMS this month.')}</td></tr>`}
          </tbody>
        </table></div>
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
    const totalSessions = days.reduce((s, d) => s + (+d.sessions || 0), 0);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    return `
      <div class="card mt-16">
        <div class="card-head">
          <div>
            <h3>${icon('clock', 20)} ${esc(A.detailName)} — Daily Breakdown</h3>
            <p class="card-sub">${esc(r.label)} · ${esc(A.detailEnroll)} · ${days.length} active days · ${FMT.hm(totalMins)} total · ${totalSessions} sessions</p>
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
              <span style="width:60px;font-size:12px;color:var(--text-3)">${d.sessions || 0} session${(+d.sessions || 0) !== 1 ? 's' : ''}</span>
            </div>`;
          }).join('') || `<p style="color:var(--text-3);text-align:center;padding:24px">No sessions recorded this month.</p>`}
        </div>

        <!-- Detail table -->
        <div class="table-wrap"><table class="data-table">
          <thead><tr>
            <th>Date</th>
            <th>Day</th>
            <th class="num">Sessions</th>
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
                <td class="num">${d.sessions || 0}</td>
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
    const r = monthRange(currentMonth());
    let csv = 'Enroll,Name,Function,Sessions,Total Hours,First Seen,Last Seen\n';
    rows.forEach(r => {
      csv += [r.enroll, '"' + (r.name || '').replace(/"/g, '""') + '"', r.function_key,
        r.session_count, (r.total_minutes / 60).toFixed(2),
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
