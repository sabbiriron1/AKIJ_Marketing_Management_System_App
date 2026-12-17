# -*- coding: utf-8 -*-
"""Build the HUB index.html: full MMS + a top-right profile selector to switch
between all employees (each showing their own tasks/calendar), plus the
"My Tasks" view and the Hours field on the calendar."""
import os, json

BASE = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender"
INDEX = os.path.join(BASE, "index_backup_original.html")  # always read the clean original
OUT = os.path.join(BASE, "index.html")  # write the hub here

# --- load employee data ---------------------------------------------------
gen_src = open(os.path.join(BASE, "All jds", "generate.py"), encoding="utf-8").read()
_ns = {}
exec(gen_src.split("os.makedirs(OUT_DIR", 1)[0], _ns)
EMPLOYEES = _ns["EMPLOYEES"]
INNO_DATES = _ns["INNO_DATES"]
_ns2 = {}
exec(open(os.path.join(BASE, "All jds", "extra_employees.py"), encoding="utf-8").read(), _ns2)
ALL = EMPLOYEES + _ns2["EXTRA_EMPLOYEES"]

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

# 1. hours + category fields on the calendar form
s = replace(s,
    "    { name: 'status', label: 'Status', type: 'select', required: true, options: Object.keys(CAL_STATUS).map(k => ({ value: k, label: CAL_STATUS[k].label })) },",
    "    { name: 'status', label: 'Status', type: 'select', required: true, options: Object.keys(CAL_STATUS).map(k => ({ value: k, label: CAL_STATUS[k].label })) },\n"
    "    { name: 'category', label: 'Type', type: 'select', required: true, options: [{ value: 'Repetitive', label: 'Repetitive (routine)' }, { value: 'Innovative', label: 'Innovative (✦ new ideas)' }] },\n"
    "    { name: 'hours', label: 'Hours', type: 'number', min: 0.5, step: 0.5, placeholder: '1' },")
s = replace(s,
    "owner: 'PR Lead', signoff: 'Sponsor', status: 'not_started' };",
    "owner: 'PR Lead', signoff: 'Sponsor', status: 'not_started', category: 'Repetitive', hours: 1 };")

# 2. day-detail modal: hours column
s = replace(s, "<th>Activity</th><th>Frequency</th><th>Status</th><th>Owner</th>",
             "<th>Activity</th><th>Frequency</th><th>Hours</th><th>Status</th><th>Owner</th>")
s = replace(s,
    "      <td>${esc(frequencyTitle(c))}</td>\n      <td>${inlineSelect('calendar-occurrence-status'",
    "      <td>${esc(frequencyTitle(c))}</td>\n      <td class=\"nowrap\">${c.hours != null ? esc(c.hours) + 'h' : '—'}</td>\n      <td>${inlineSelect('calendar-occurrence-status'")

# 3. calendar month table: hours column + day-cell hours badge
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

# 4. CSS: hours badge + profile select
s = replace(s, "</style>",
    ".cal-day-hrs{display:inline-flex;align-items:center;font-size:10px;font-weight:700;color:var(--text-3);background:var(--surface-2);border:1px solid var(--border);border-radius:999px;padding:0 6px;line-height:16px;margin-left:4px}\n"
    ".cal-day-hrs.good{color:var(--success);background:var(--success-soft);border-color:transparent}\n"
    ".cal-day-hrs.warn{color:var(--warning);background:var(--warning-soft);border-color:transparent}\n"
    ".profile-select{appearance:none;background:var(--surface);border:1px solid var(--border-strong);border-radius:999px;color:var(--text);font-family:var(--font);font-size:12.5px;font-weight:600;padding:7px 30px 7px 14px;cursor:pointer;max-width:240px;background-image:linear-gradient(45deg,transparent 50%,var(--text-3) 50%),linear-gradient(135deg,var(--text-3) 50%,transparent 50%);background-position:calc(100% - 15px) 50%,calc(100% - 11px) 50%;background-size:4px 4px,4px 4px;background-repeat:no-repeat}\n"
    ".profile-select:focus{outline:none;border-color:var(--primary);box-shadow:0 0 0 3px var(--primary-soft)}\n</style>")

# 5. topbar: replace user-chip with profile selector
s = replace(s,
    '''          <span class="user-chip">
            <span class="user-avatar" id="userAvatar">SP</span>
            <span class="user-name" id="userName">Strategic Planning and Analysis</span>
          </span>''',
    '          <select class="profile-select" id="profileSelect" data-change="profile" title="Select employee" aria-label="Select employee"></select>')

# 6. updateChrome: sync the selector instead of avatar/name
s = replace(s,
    '''  const userName = (state.settings && state.settings.userName) || 'Strategic Planning and Analysis';
  const nameEl = $('#userName');
  if (nameEl) nameEl.textContent = userName;
  const avatar = $('#userAvatar');
  if (avatar) avatar.textContent = initials(userName);''',
    '''  const userName = (state.settings && state.settings.userName) || 'Strategic Planning and Analysis';
  const sel = $('#profileSelect');
  if (sel) sel.value = userName;''')

# 7. renderTasks view + VIEWS + NAV entries (additive)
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
s = replace(s, "const VIEWS = {\n  dashboard: { title: 'Control Tower', render: renderDashboard },",
             RENDER_TASKS.strip() + "\n\nconst VIEWS = {\n  tasks: { title: 'My Tasks', render: renderTasks },\n  dashboard: { title: 'Control Tower', render: renderDashboard },")
s = replace(s,
    "  { section: 'Overview', items: [\n    { view: 'dashboard', label: 'Control Tower', icon: 'dashboard' },",
    "  { section: 'Overview', items: [\n    { view: 'tasks', label: 'My Tasks', icon: 'check' },\n    { view: 'dashboard', label: 'Control Tower', icon: 'dashboard' },")

# 8. profile selector: data + logic (before init)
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
emp_json = json.dumps(EMPLOYEE_DATA, ensure_ascii=False, indent=2)
PROFILE_JS = PROFILE_JS.replace("/*__EMPLOYEES__*/", emp_json)
s = replace(s, "/* -------------------------------------------------------------------------\n   24. Init & global listeners",
             PROFILE_JS + "\n\n/* -------------------------------------------------------------------------\n   24. Init & global listeners")

# 9. handleChange: add 'profile' case
s = replace(s,
    "  } else if (change === 'campaign-status') {\n    const cm = findById(state.campaigns, id);\n    if (!cm) return;\n    cm.status = el.value;\n    save(); renderView();\n    toast('Campaign / scheme status updated.');\n  }\n}",
    "  } else if (change === 'campaign-status') {\n    const cm = findById(state.campaigns, id);\n    if (!cm) return;\n    cm.status = el.value;\n    save(); renderView();\n    toast('Campaign / scheme status updated.');\n  } else if (change === 'profile') {\n    selectProfile(el.value);\n  }\n}")

# 10. init: populate the selector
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

with open(OUT, "w", encoding="utf-8") as f:
    f.write(s)

print("Hub index.html written. Employees:", len(EMPLOYEE_DATA))
print("Total activities across all employees:", sum(len(e['calendar']) for e in EMPLOYEE_DATA.values()))
