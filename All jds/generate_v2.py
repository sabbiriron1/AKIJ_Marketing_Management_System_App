# -*- coding: utf-8 -*-
"""Generate per-employee HTML files that are VERBATIM copies of index.html with ALL
its views/navigation intact (Control Tower, System Overview, Process Architecture, ...).
Only the per-employee parts are customised:
  - calendar seed  -> the employee's JD tasks (with an added Hours field)
  - display name   -> the employee
  - a new "My Tasks" view is ADDED (JD: Innovative vs Repetitive), nothing is removed.
"""
import os, json

BASE = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender"
INDEX = os.path.join(BASE, "index_backup_original.html")  # always read the clean original
OUT_DIR = os.path.join(BASE, "All Marketing")

# Reuse the employee schedule data authored in generate.py.
gen_path = os.path.join(BASE, "All jds", "generate.py")
gen_src = open(gen_path, encoding="utf-8").read()
_data_ns = {}
exec(gen_src.split("os.makedirs(OUT_DIR", 1)[0], _data_ns)
EMPLOYEES = _data_ns["EMPLOYEES"]
HOLIDAYS = _data_ns["HOLIDAYS"]
INNO_DATES = _data_ns["INNO_DATES"]

# Second batch of employees (downloaded JDs) — loaded from extra_employees.py
_extra_ns = {}
exec(open(os.path.join(BASE, "All jds", "extra_employees.py"), encoding="utf-8").read(), _extra_ns)
EMPLOYEES = EMPLOYEES + _extra_ns["EXTRA_EMPLOYEES"]

with open(INDEX, encoding="utf-8") as f:
    SRC = f.read()

def replace(s, old, new, count=1):
    if count == -1:
        if old not in s:
            raise ValueError("REPLACE-ALL MISSING: %r" % old[:80])
        return s.replace(old, new)
    if s.count(old) < count:
        raise ValueError("REPLACE MISSING (need %d): %r" % (count, old[:120]))
    return s.replace(old, new, count)

# ---------------------------------------------------------------- calendar builder
def build_calendar(emp):
    cal = []
    n = 0
    def add(**kw):
        nonlocal n
        n += 1
        e = {
            "id": "cal-%d" % n, "period": "", "activity": "",
            "owner": emp["name"], "signoff": emp["supervisor"], "status": "not_started",
            "date": "", "endDate": "", "timeline": "single", "frequency": "once",
            "monthlyMode": "day", "lastDays": "", "weekdays": [],
        }
        e.update(kw)
        cal.append(e)
    for title, hours in emp["daily"]:
        add(activity=title, period="Daily", frequency="daily", date="2026-01-01", hours=hours)
    for wd, items in sorted(emp["weekly"].items()):
        for title, hours in items:
            add(activity=title, period="Weekly", frequency="weekly", weekdays=[int(wd)], date="2026-01-01", hours=hours)
    m_dates = ["2026-01-24", "2026-01-26"]
    for i, (title, hours) in enumerate(emp["monthly"]):
        add(activity=title, period="Monthly", frequency="monthly", date=m_dates[i % 2], hours=hours)
    for i, (title, hours) in enumerate(emp["innovative"]):
        add(activity=title, period="Innovative", frequency="once",
            date=INNO_DATES[i % len(INNO_DATES)], hours=hours, category="Innovative")
    return cal

# ---------------------------------------------------------------- renderTasks (ADDED view)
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

# ---------------------------------------------------------------- transform
def transform(src, emp):
    s = src

    # 1. title — append employee name
    s = replace(s,
        "<title>AKIJ Resource — Marketing Management System</title>",
        "<title>AKIJ Resource — Marketing Management System — " + emp["name"] + "</title>")

    # 2. display name (topbar user chip)
    s = replace(s,
        '"userName": "Strategic Planning and Analysis"',
        '"userName": "' + emp["name"] + '"')

    # 3. replace ONLY the calendar array inside SEED with the employee's tasks
    cal_key = '"calendar": ['
    cal_start = s.index(cal_key)
    comment_idx = s.index("Sample data builder")
    seed_close = s.rindex("};", cal_start, comment_idx)
    cal_end = s.rindex("]", cal_start, seed_close) + 1
    cal_json = json.dumps(build_calendar(emp), indent=2, ensure_ascii=False)
    _lines = cal_json.split("\n")
    cal_json = "\n".join([_lines[0]] + ["  " + ln for ln in _lines[1:]])
    s = s[:cal_start] + '"calendar": ' + cal_json + s[cal_end:]

    # 4. per-employee storage key
    s = replace(s,
        "const STORAGE_KEY = 'akij_marketing_mms_v1';",
        "const STORAGE_KEY = 'akij_mkt_tracker_" + emp["enroll"] + "_v1';")

    # 5. add category + hours fields to the calendar form
    s = replace(s,
        "    { name: 'status', label: 'Status', type: 'select', required: true, options: Object.keys(CAL_STATUS).map(k => ({ value: k, label: CAL_STATUS[k].label })) },",
        "    { name: 'status', label: 'Status', type: 'select', required: true, options: Object.keys(CAL_STATUS).map(k => ({ value: k, label: CAL_STATUS[k].label })) },\n"
        "    { name: 'category', label: 'Type', type: 'select', required: true, options: [{ value: 'Repetitive', label: 'Repetitive (routine)' }, { value: 'Innovative', label: 'Innovative (✦ new ideas)' }] },\n"
        "    { name: 'hours', label: 'Hours', type: 'number', min: 0.5, step: 0.5, placeholder: '1' },")

    # 6. calendarForm default owner/signoff + category/hours
    s = replace(s,
        "owner: 'PR Lead', signoff: 'Sponsor', status: 'not_started' };",
        ("owner: '%NAME%', signoff: '%SUP%', status: 'not_started', category: 'Repetitive', hours: 1 };"
         .replace('%NAME%', emp["name"]).replace('%SUP%', emp["supervisor"])))

    # 7. day-detail modal: hours column
    s = replace(s, "<th>Activity</th><th>Frequency</th><th>Status</th><th>Owner</th>",
                 "<th>Activity</th><th>Frequency</th><th>Hours</th><th>Status</th><th>Owner</th>")
    s = replace(s,
        "      <td>${esc(frequencyTitle(c))}</td>\n      <td>${inlineSelect('calendar-occurrence-status'",
        "      <td>${esc(frequencyTitle(c))}</td>\n      <td class=\"nowrap\">${c.hours != null ? esc(c.hours) + 'h' : '—'}</td>\n      <td>${inlineSelect('calendar-occurrence-status'")

    # 8. calendar month table: hours column + hours in day cells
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

    # 9. CSS for the hours badge
    s = replace(s, "</style>",
        ".cal-day-hrs{display:inline-flex;align-items:center;font-size:10px;font-weight:700;color:var(--text-3);background:var(--surface-2);border:1px solid var(--border);border-radius:999px;padding:0 6px;line-height:16px;margin-left:4px}\n"
        ".cal-day-hrs.good{color:var(--success);background:var(--success-soft);border-color:transparent}\n"
        ".cal-day-hrs.warn{color:var(--warning);background:var(--warning-soft);border-color:transparent}\n</style>")

    # 10. ADD "My Tasks" view (renderTasks) + VIEWS entry + NAV item (nothing removed)
    s = replace(s, "const VIEWS = {\n  dashboard: { title: 'Control Tower', render: renderDashboard },",
                 RENDER_TASKS.strip() + "\n\nconst VIEWS = {\n  tasks: { title: 'My Tasks', render: renderTasks },\n  dashboard: { title: 'Control Tower', render: renderDashboard },")
    s = replace(s,
        "  { section: 'Overview', items: [\n    { view: 'dashboard', label: 'Control Tower', icon: 'dashboard' },",
        "  { section: 'Overview', items: [\n    { view: 'tasks', label: 'My Tasks', icon: 'check' },\n    { view: 'dashboard', label: 'Control Tower', icon: 'dashboard' },")

    return s

# ---------------------------------------------------------------- run
os.makedirs(OUT_DIR, exist_ok=True)
count = 0
for emp in EMPLOYEES:
    html = transform(SRC, emp)
    fname = emp["name"] + ".html"
    with open(os.path.join(OUT_DIR, fname), "w", encoding="utf-8") as f:
        f.write(html)
    print("OK  %-26s %s activities" % (emp["name"], len(build_calendar(emp))))
    count += 1

print("\nGenerated %d files -> %s" % (count, OUT_DIR))
