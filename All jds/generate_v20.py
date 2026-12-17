# -*- coding: utf-8 -*-
"""Build v2.0 = hub MMS + MarTech layer + Overall Overview, into v2.0/index.html.
Reads the clean original backup and applies the full transform in one pass."""
import os, json

BASE = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender"
INDEX = os.path.join(BASE, "index_backup_original.html")   # clean original
OUT_DIR = os.path.join(BASE, "v2.0")
OUT = os.path.join(OUT_DIR, "index.html")

# --- employee data (for the hub selector) ---------------------------------
gen_src = open(os.path.join(BASE, "All jds", "generate.py"), encoding="utf-8").read()
_ns = {}
exec(gen_src.split("os.makedirs(OUT_DIR", 1)[0], _ns)
EMPLOYEES = _ns["EMPLOYEES"]
INNO_DATES = _ns["INNO_DATES"]
_ns2 = {}
exec(open(os.path.join(BASE, "All jds", "extra_employees.py"), encoding="utf-8").read(), _ns2)
ALL = EMPLOYEES + _ns2["EXTRA_EMPLOYEES"]

# --- v2.0 data -------------------------------------------------------------
_ns3 = {}
exec(open(os.path.join(BASE, "All jds", "v2_data.py"), encoding="utf-8").read(), _ns3)
MARTECH = _ns3["MARTECH"]
FUNCTIONS = _ns3["FUNCTIONS"]

def build_calendar(emp):
    cal = []; n = 0
    def add(**kw):
        nonlocal n; n += 1
        e = {"id": "cal-%d" % n, "period": "", "activity": "", "owner": emp["name"],
             "signoff": emp["supervisor"], "status": "not_started", "date": "", "endDate": "",
             "timeline": "single", "frequency": "once", "monthlyMode": "day", "lastDays": "", "weekdays": []}
        e.update(kw); cal.append(e)
    for title, hours in emp["daily"]:
        add(activity=title, period="Daily", frequency="daily", date="2026-01-01", hours=hours)
    for wd, items in sorted(emp["weekly"].items()):
        for title, hours in items:
            add(activity=title, period="Weekly", frequency="weekly", weekdays=[int(wd)], date="2026-01-01", hours=hours)
    m_dates = ["2026-01-24", "2026-01-26"]
    for i, (title, hours) in enumerate(emp["monthly"]):
        add(activity=title, period="Monthly", frequency="monthly", date=m_dates[i % 2], hours=hours)
    for i, (title, hours) in enumerate(emp["innovative"]):
        add(activity=title, period="Innovative", frequency="once", date=INNO_DATES[i % len(INNO_DATES)], hours=hours, category="Innovative")
    return cal

EMPLOYEE_DATA = {}
for emp in ALL:
    EMPLOYEE_DATA[emp["name"]] = {
        "profile": {"name": emp["name"], "enroll": emp["enroll"], "designation": emp["designation"],
                    "department": emp["department"], "section": emp["section"], "sbu": emp["sbu"],
                    "supervisor": emp["supervisor"], "location": emp["location"], "purpose": emp["purpose"]},
        "calendar": build_calendar(emp),
    }

src = open(INDEX, encoding="utf-8").read()

def replace(s, old, new, count=1):
    if count == -1:
        if old not in s: raise ValueError("REPLACE-ALL MISSING: %r" % old[:80])
        return s.replace(old, new)
    if s.count(old) < count: raise ValueError("REPLACE MISSING (need %d): %r" % (count, old[:120]))
    return s.replace(old, new, count)

s = src

# ============================ HUB TRANSFORMS (same as generate_hub) ============================
s = replace(s,
    "    { name: 'status', label: 'Status', type: 'select', required: true, options: Object.keys(CAL_STATUS).map(k => ({ value: k, label: CAL_STATUS[k].label })) },",
    "    { name: 'status', label: 'Status', type: 'select', required: true, options: Object.keys(CAL_STATUS).map(k => ({ value: k, label: CAL_STATUS[k].label })) },\n"
    "    { name: 'category', label: 'Type', type: 'select', required: true, options: [{ value: 'Repetitive', label: 'Repetitive (routine)' }, { value: 'Innovative', label: 'Innovative (✦ new ideas)' }] },\n"
    "    { name: 'hours', label: 'Hours', type: 'number', min: 0.5, step: 0.5, placeholder: '1' },")
s = replace(s, "owner: 'PR Lead', signoff: 'Sponsor', status: 'not_started' };",
             "owner: 'PR Lead', signoff: 'Sponsor', status: 'not_started', category: 'Repetitive', hours: 1 };")
s = replace(s, "<th>Activity</th><th>Frequency</th><th>Status</th><th>Owner</th>",
             "<th>Activity</th><th>Frequency</th><th>Hours</th><th>Status</th><th>Owner</th>")
s = replace(s,
    "      <td>${esc(frequencyTitle(c))}</td>\n      <td>${inlineSelect('calendar-occurrence-status'",
    "      <td>${esc(frequencyTitle(c))}</td>\n      <td class=\"nowrap\">${c.hours != null ? esc(c.hours) + 'h' : '—'}</td>\n      <td>${inlineSelect('calendar-occurrence-status'")
s = replace(s,
    "<thead><tr><th>Date</th><th>Frequency</th><th>Period</th><th>Activity</th><th>Owner</th><th>Sign-off</th><th>Default status</th><th class=\"right\">Actions</th></tr></thead>",
    "<thead><tr><th>Date</th><th>Frequency</th><th>Hours</th><th>Period</th><th>Activity</th><th>Owner</th><th>Sign-off</th><th>Default status</th><th class=\"right\">Actions</th></tr></thead>")
s = replace(s,
    "<td class=\"nowrap\">${badge(frequencyTitle(c), freq.tone)}</td>",
    "<td class=\"nowrap\">${badge(frequencyTitle(c), freq.tone)}</td>\n      <td class=\"nowrap\">${c.hours != null ? esc(c.hours) + 'h' : '—'}</td>")
s = replace(s, 'colspan="8">', 'colspan="9">')
s = replace(s,
    "    const items = calSortItems(list.filter(c => calOccursOn(c, ds)), ds);",
    "    const items = calSortItems(list.filter(c => calOccursOn(c, ds)), ds);\n    const dayHrs = items.reduce((a, c) => a + (Number(c.hours) || 0), 0);\n    const dayHrsCls = dayHrs > 0 ? (dayHrs >= 8 && dayHrs <= 10 ? ' good' : ' warn') : '';")
s = replace(s,
    '<div class="cal-day-head"><span class="cal-day-num">${dayNum}</span>${ds === todayStr ? \'<span class="cal-today-tag">Today</span>\' : \'\'}</div>',
    '<div class="cal-day-head"><span class="cal-day-num">${dayNum}</span>${dayHrs > 0 ? \'<span class="cal-day-hrs\' + dayHrsCls + \'">\' + dayHrs + \'h</span>\' : \'\'}${ds === todayStr ? \'<span class="cal-today-tag">Today</span>\' : \'\'}</div>')
s = replace(s, "</style>",
    ".cal-day-hrs{display:inline-flex;align-items:center;font-size:10px;font-weight:700;color:var(--text-3);background:var(--surface-2);border:1px solid var(--border);border-radius:999px;padding:0 6px;line-height:16px;margin-left:4px}\n"
    ".cal-day-hrs.good{color:var(--success);background:var(--success-soft);border-color:transparent}\n"
    ".cal-day-hrs.warn{color:var(--warning);background:var(--warning-soft);border-color:transparent}\n"
    ".profile-select{appearance:none;background:var(--surface);border:1px solid var(--border-strong);border-radius:999px;color:var(--text);font-family:var(--font);font-size:12.5px;font-weight:600;padding:7px 30px 7px 14px;cursor:pointer;max-width:240px;background-image:linear-gradient(45deg,transparent 50%,var(--text-3) 50%),linear-gradient(135deg,var(--text-3) 50%,transparent 50%);background-position:calc(100% - 15px) 50%,calc(100% - 11px) 50%;background-size:4px 4px,4px 4px;background-repeat:no-repeat}\n"
    ".profile-select:focus{outline:none;border-color:var(--primary);box-shadow:0 0 0 3px var(--primary-soft)}\n"
    ".mt-tech{display:flex;flex-direction:column;gap:6px;margin-top:8px}\n"
    ".mt-tech .mt-cat{font-weight:700;font-size:12.6px;display:flex;align-items:center;gap:8px;justify-content:space-between}\n"
    ".mt-tech .mt-tools{font-size:12px;color:var(--text-2);line-height:1.5}\n"
    ".mt-tech .mt-tools b{color:var(--text);font-weight:600}\n"
    ".overview-sec{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:var(--text-3);margin:16px 0 8px}\n</style>")
s = replace(s,
    '''          <span class="user-chip">
            <span class="user-avatar" id="userAvatar">SP</span>
            <span class="user-name" id="userName">Strategic Planning and Analysis</span>
          </span>''',
    '          <select class="profile-select" id="profileSelect" data-change="profile" title="Select employee" aria-label="Select employee"></select>')
s = replace(s,
    '''  const userName = (state.settings && state.settings.userName) || 'Strategic Planning and Analysis';
  const nameEl = $('#userName');
  if (nameEl) nameEl.textContent = userName;
  const avatar = $('#userAvatar');
  if (avatar) avatar.textContent = initials(userName);''',
    '''  const userName = (state.settings && state.settings.userName) || 'Strategic Planning and Analysis';
  const sel = $('#profileSelect');
  if (sel) sel.value = userName;''')

RENDER_TASKS = r'''
function renderTasks() {
  const list = state.calendar || [];
  const innovative = list.filter(c => c.category === 'Innovative');
  const repetitive = list.filter(c => c.category !== 'Innovative');
  const prof = state.profile || {};
  const dailyHrs = list.filter(c => c.frequency === 'daily').reduce((a, c) => a + (Number(c.hours) || 0), 0);

  function taskTable(items) {
    const rows = items.slice().sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999'))).map(c => {
      const col = calColor(c);
      const freq = FREQUENCY[c.frequency || 'once'] || { label: c.frequency || 'One-time', tone: 'neutral' };
      return `<tr>
        <td><div class="day-act-wrap"><span class="day-act-color" style="background:${col.border}"></span><div class="cell-title">${c.category === 'Innovative' ? '✦ ' : ''}${esc(c.activity)}</div></div></td>
        <td class="nowrap">${badge(frequencyTitle(c), freq.tone)}</td>
        <td class="nowrap">${c.hours != null ? esc(c.hours) + 'h' : '—'}</td>
        <td>${esc(c.owner || '—')}</td>
        <td class="right nowrap">${iconBtn('edit-calendar', c.id, 'edit', 'Edit activity')} ${iconBtn('delete-calendar', c.id, 'trash', 'Delete activity', 'danger-hover')}</td>
      </tr>`;
    }).join('');
    return `<div class="table-wrap"><table class="data-table"><thead><tr><th>Task</th><th>Frequency</th><th>Hours</th><th>Owner</th><th class="right">Actions</th></tr></thead><tbody>${rows || `<tr><td colspan="5">${emptyState('check', 'No tasks yet', 'Add a task from the Calendar view.')}</td></tr>`}</tbody></table></div>`;
  }

  return `
    ${pageHead('My Work', 'My Tasks — Job Description', 'Every JD task is a scheduled calendar activity. ✦ = Innovative work · target 8–10 hours per working day (Sun–Thu).', addBtn('add-calendar', 'Task'))}
    ${prof.name ? `<div class="card">
      <div class="card-head">
        <div><h3>${esc(prof.name)}</h3><p class="card-sub">${esc(prof.designation)} · ${esc(prof.section)} · ${esc(prof.sbu || '')}</p></div>
        <div>${badge(prof.section, 'info')} ${badge(prof.supervisor ? 'Reports to: ' + prof.supervisor : '', 'neutral')}</div>
      </div>
      <div class="callout">${icon('check', 18)}<div><strong>Job purpose.</strong> ${esc(prof.purpose || '—')}</div></div>
    </div>` : ''}
    <div class="card mt-16">
      <div class="card-head"><div><h3>✦ Innovative Work</h3><p class="card-sub">New ideas, methods, solutions and initiatives · ${innovative.length} task(s)</p></div></div>
      ${taskTable(innovative)}
    </div>
    <div class="card mt-16">
      <div class="card-head"><div><h3>Repetitive Work</h3><p class="card-sub">Recurring operational, coordination and reporting tasks · ${repetitive.length} task(s) · daily core ${dailyHrs}h</p></div></div>
      ${taskTable(repetitive)}
    </div>`;
}
'''

# ============================ V2.0: MarTech + Overview ============================
V20_JS = r'''
const MARTECH = /*__MARTECH__*/;
const FUNCTIONS = /*__FUNCTIONS__*/;

function adoptTone(a) { return a === 'Live' ? 'success' : a === 'Pilot' ? 'warning' : a === 'Planned' ? 'info' : 'neutral'; }

function renderMartech() {
  const counts = { Live: 0, Pilot: 0, Planned: 0, Retired: 0 };
  MARTECH.forEach(m => { counts[m.adopt] = (counts[m.adopt] || 0) + 1; });
  const rows = MARTECH.map(m => `<tr>
    <td class="cell-title">${esc(m.cat)}</td>
    <td>${m.fn.map(f => badge(f, 'neutral')).join(' ')}</td>
    <td>${m.tools.map(t => `<div class="cell-sub">${esc(t)}</div>`).join('')}</td>
    <td class="nowrap">${badge(m.adopt, adoptTone(m.adopt))}</td>
    <td class="nowrap">${esc(m.src)}</td>
    <td class="nowrap">${esc(m.proc)}</td>
    <td class="nowrap">${esc(m.kpi)}</td>
  </tr>`).join('');
  return `
    ${pageHead('Marketing Technology', 'MarTech Stack', 'The software and platform stack marketing teams use to create, automate, manage and measure campaigns — 18 categories mapped to the 9 marketing functions.', '')}
    <div class="kpi-grid">
      ${[['Categories', MARTECH.length], ['Live', counts.Live], ['Pilot', counts.Pilot], ['Planned', counts.Planned]].map(([l, v]) => `<div class="kpi-card"><div class="kpi-label">${l}</div><div class="kpi-value">${v}</div></div>`).join('')}
    </div>
    <div class="callout mt-16">${icon('sparkle', 18)}<div>Adoption status: <strong>Live</strong> (in production) · <strong>Pilot</strong> (testing) · <strong>Planned</strong> (roadmap) · <strong>Retired</strong> (decommissioned).</div></div>
    <div class="table-wrap mt-16"><table class="data-table registry-table">
      <thead><tr><th>Category</th><th>Function(s)</th><th>Tools</th><th>Adoption</th><th>Data source</th><th>Process</th><th>KPI</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

function renderTechByFunction() {
  const cards = FUNCTIONS.map(f => {
    const tech = (f.tech || []).map(t => {
      const m = MARTECH.find(x => x.cat === t);
      if (!m) return '';
      return `<div class="mt-tech">
        <div class="mt-cat"><span>${esc(t)}</span>${badge(m.adopt, adoptTone(m.adopt))}</div>
        <div class="mt-tools">${m.tools.map(esc).join(' · ')}</div>
      </div>`;
    }).join('');
    return `<div class="card">
      <div class="card-head">
        <div><h3>${esc(f.name)}</h3><p class="card-sub">${esc(f.owner)}</p></div>
        <div>${f.proc.map(p => badge(p, 'info')).join(' ')}</div>
      </div>
      ${tech || '<div class="muted small">No MarTech assigned yet.</div>'}
    </div>`;
  }).join('');
  return `
    ${pageHead('Marketing Technology', 'Technology by Function', 'Each marketing function and the MarTech stack it uses.', '')}
    <div class="grid-2">${cards}</div>`;
}

function renderOverall() {
  const maintRows = FUNCTIONS.map(f => `<tr>
    <td class="cell-title">${esc(f.name)}</td>
    <td>${esc(f.owner)}</td>
    <td>${f.proc.map(p => badge(p, 'info')).join(' ')}</td>
    <td>${f.kpis.map(k => `<div class="cell-sub">${esc(k)}</div>`).join('')}</td>
  </tr>`).join('');
  const fulfillCards = FUNCTIONS.map(f => `<div class="card">
    <div class="card-head">
      <div><h3>${esc(f.name)}</h3><p class="card-sub">${esc(f.owner)}</p></div>
      <div>${f.proc.map(p => badge(p, 'info')).join(' ')}</div>
    </div>
    <div class="overview-sec">KPIs</div>
    ${f.kpis.map(k => `<div class="cell-sub" style="margin-bottom:4px">${icon('check', 13)} ${esc(k)}</div>`).join('')}
    <div class="overview-sec">How daily activities fill these KPIs</div>
    ${f.daily.map(d => `<div class="cell-sub" style="margin-bottom:4px">${icon('calendar', 13)} ${esc(d)}</div>`).join('')}
  </div>`).join('');
  return `
    ${pageHead('Management', 'Overall Overview', 'Which marketing functions maintain the MMS and how they fill their KPIs through daily activities.', '')}
    <div class="callout">${icon('chart', 18)}<div>This view is for <strong>Strategic Planning &amp; Analysis and management</strong>: it shows the 9 functions that maintain the MMS, their process ownership, and the daily activities that drive each KPI.</div></div>
    <div class="card">
      <div class="card-head"><div><h3>MMS Maintenance Map</h3><p class="card-sub">9 marketing functions → processes maintained → KPIs</p></div></div>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>Function</th><th>Owner role</th><th>Processes maintained</th><th>KPIs</th></tr></thead>
        <tbody>${maintRows}</tbody>
      </table></div>
    </div>
    <div class="grid-2 mt-16">${fulfillCards}</div>`;
}
'''

V20_JS = V20_JS.replace("/*__MARTECH__*/", json.dumps(MARTECH, ensure_ascii=False)).replace("/*__FUNCTIONS__*/", json.dumps(FUNCTIONS, ensure_ascii=False))

# Insert renderTasks + v2.0 render functions before VIEWS
s = replace(s, "const VIEWS = {\n  dashboard: { title: 'Control Tower', render: renderDashboard },",
             RENDER_TASKS.strip() + "\n\n" + V20_JS.strip() + "\n\nconst VIEWS = {\n  tasks: { title: 'My Tasks', render: renderTasks },\n  overall: { title: 'Overall Overview', render: renderOverall },\n  martech: { title: 'MarTech Stack', render: renderMartech },\n  techbyfunction: { title: 'Technology by Function', render: renderTechByFunction },\n  dashboard: { title: 'Control Tower', render: renderDashboard },")

# NAV: add Overall Overview to Overview; add a Marketing Technology section
s = replace(s,
    "  { section: 'Overview', items: [\n    { view: 'dashboard', label: 'Control Tower', icon: 'dashboard' },",
    "  { section: 'Overview', items: [\n    { view: 'overall', label: 'Overall Overview', icon: 'chart' },\n    { view: 'tasks', label: 'My Tasks', icon: 'check' },\n    { view: 'dashboard', label: 'Control Tower', icon: 'dashboard' },")
s = replace(s,
    "  { section: 'Operating Model', items: [",
    "  { section: 'Marketing Technology', items: [\n    { view: 'martech', label: 'MarTech Stack', icon: 'sparkle' },\n    { view: 'techbyfunction', label: 'Technology by Function', icon: 'chart' }\n  ] },\n  { section: 'Operating Model', items: [")

# Profile selector (hub)
PROFILE_JS = r'''
const EMPLOYEE_DATA = /*__EMPLOYEES__*/;

function populateProfileSelect() {
  const sel = $('#profileSelect');
  if (!sel) return;
  const names = Object.keys(EMPLOYEE_DATA).sort();
  sel.innerHTML = names.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('');
}

function selectProfile(name) {
  const emp = EMPLOYEE_DATA[name];
  if (!emp) return;
  state.calendar = clone(emp.calendar);
  state.profile = clone(emp.profile);
  state.settings.userName = name;
  save();
  renderView();
  toast('Loaded: ' + name);
}
'''
PROFILE_JS = PROFILE_JS.replace("/*__EMPLOYEES__*/", json.dumps(EMPLOYEE_DATA, ensure_ascii=False, indent=2))
s = replace(s, "/* -------------------------------------------------------------------------\n   24. Init & global listeners",
             PROFILE_JS + "\n\n/* -------------------------------------------------------------------------\n   24. Init & global listeners")
s = replace(s,
    "  } else if (change === 'campaign-status') {\n    const cm = findById(state.campaigns, id);\n    if (!cm) return;\n    cm.status = el.value;\n    save(); renderView();\n    toast('Campaign / scheme status updated.');\n  }\n}",
    "  } else if (change === 'campaign-status') {\n    const cm = findById(state.campaigns, id);\n    if (!cm) return;\n    cm.status = el.value;\n    save(); renderView();\n    toast('Campaign / scheme status updated.');\n  } else if (change === 'profile') {\n    selectProfile(el.value);\n  }\n}")
s = replace(s, "  applyTheme();\n  buildNav();",
  "  applyTheme();\n  buildNav();\n  populateProfileSelect();\n"
  "  if (!EMPLOYEE_DATA[state.settings.userName]) {\n"
  "    const _first = Object.keys(EMPLOYEE_DATA).sort()[0];\n"
  "    if (_first) {\n"
  "      state.calendar = clone(EMPLOYEE_DATA[_first].calendar);\n"
  "      state.profile = clone(EMPLOYEE_DATA[_first].profile);\n"
  "      state.settings.userName = _first;\n"
  "    }\n"
  "  }")

os.makedirs(OUT_DIR, exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    f.write(s)

print("v2.0 written ->", OUT)
print("Employees:", len(EMPLOYEE_DATA), "| MarTech categories:", len(MARTECH), "| Functions:", len(FUNCTIONS))
