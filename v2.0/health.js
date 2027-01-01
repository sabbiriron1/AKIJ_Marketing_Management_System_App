/* Health tab (Admin Panel): is the database well? System Admins only; the database checks that too (supabase/health_check.sql). */
(function () {
  const H = { rows: null, at: null, busy: false, err: '', missing: false };
  const TONE = { good: ['success', 'Good'], watch: ['warning', 'Watch'], problem: ['danger', 'Problem'] };
  const ok = () => typeof isAdmin === 'function' && isAdmin() && cloudSignedIn();
  const redraw = () => { if (ui.view === 'admin') renderView(); };
  async function load() {
    if (H.busy || !ok()) return;
    H.busy = true; H.err = '';
    try {
      const r = await cloud.sb.rpc('mms_health');
      if (r.error) {
        H.missing = /mms_health|schema cache/i.test(r.error.message || '') && /not find|does not exist/i.test(r.error.message || '');
        H.err = H.missing ? '' : (r.error.message || 'The check did not answer.');
      } else { H.rows = (r.data && r.data.rows) || []; H.at = new Date(); H.missing = false; }
    } catch (e) { H.err = 'The check did not answer. The database may be very busy.'; }
    H.busy = false; redraw();
  }
  function render() {
    if (!ok()) return emptyState('shield', 'Admin access required', 'Only System Admins can open the health check.');
    if (!H.rows && !H.busy && !H.err && !H.missing) setTimeout(load, 0);
    const rows = H.rows || [], count = s => rows.filter(x => x.status === s).length, bad = count('problem'), watch = count('watch');
    const tone = bad ? 'danger' : watch ? 'warning' : 'success';
    const head = bad ? bad + (bad === 1 ? ' problem needs' : ' problems need') + ' you' : watch ? watch + (watch === 1 ? ' thing' : ' things') + ' to watch' : 'Everything is well';
    const btn = `<button type="button" class="btn" data-action="health-check"${H.busy ? ' disabled' : ''}>${icon('activity', 15)}<span>${H.busy ? 'Checking…' : 'Check now'}</span></button>`;
    const order = { problem: 0, watch: 1, good: 2 };
    const body = H.missing ? `<div class="callout warning mt-16">${icon('alert', 18)}<div><strong>The health check is not installed yet.</strong> Run supabase/health_check.sql once in the Supabase SQL Editor, then press Check now.</div></div>`
      : H.err ? `<div class="callout danger mt-16">${icon('alert', 18)}<div><strong>The check failed.</strong> ${esc(H.err)} Wait a minute and press Check now. If it fails again, open the guide book in the safety folder: "MMS is slow or shows timeout".</div></div>`
      : !H.rows ? `<p class="muted mt-16">Checking the database…</p>`
      : `<div class="callout ${tone} mt-16" role="status">${icon(bad || watch ? 'alert' : 'check', 18)}<div><strong>${esc(head)}</strong> · checked at ${esc(H.at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}</div></div>
        <div class="table-wrap mt-16"><table class="data-table"><thead><tr><th scope="col">Check</th><th scope="col">Now</th><th scope="col">Result</th><th scope="col">What to do</th></tr></thead><tbody>
        ${rows.slice().sort((a, b) => (order[a.status] - order[b.status])).map(x => { const t = TONE[x.status] || TONE.watch; return `<tr><td><div class="cell-title">${esc(x.label)}</div></td><td>${esc(x.value)}</td><td><span class="badge ${t[0]}">${t[1]}</span></td><td>${x.status === 'good' ? '<span class="muted">Nothing</span>' : esc(x.help)}</td></tr>`; }).join('')}
        </tbody></table></div>`;
    return `<div class="card mt-16"><div class="card-head"><div><h3>Database health</h3><p class="card-sub">Look here once a day. "SQL file" means a file in the project folder safety/sql; the guide book there explains every step.</p></div>${btn}</div>${body}</div>`;
  }
  document.addEventListener('click', e => { if (e.target && e.target.closest && e.target.closest('[data-action="health-check"]')) { load(); redraw(); } });
  window.HEALTH = { render, load };
})();
