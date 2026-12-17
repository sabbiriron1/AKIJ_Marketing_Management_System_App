import os, json
BASE = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender\All Marketing"
f = os.path.join(BASE, "Md. Sabbir Ahmed.html")
html = open(f, encoding="utf-8").read()

# 1. Confirm all original view render functions are still present
views = ["renderDashboard","renderFramework","renderProcesses","renderGateway","renderCampaigns",
         "renderCoverage","renderCrisis","renderRegistry","renderTracker","renderStakeholders",
         "renderObjectives","renderGovernance","renderControls","renderEvidence","renderPerformance",
         "renderCalendar","renderReference","renderSettings","renderTasks"]
missing = [v for v in views if ("function %s(" % v) not in html and ("function %s " % v) not in html]
print("Missing view functions:", missing or "NONE (all 19 present)")

# 2. Confirm original NAV sections are present
for label in ["Control Tower","System Overview","Process Architecture","Brand Custodian Gateway",
              "Campaign & Scheme","Coverage & Sentiment","Crisis Center","Award Registry","Award Tracker",
              "Stakeholders & Media","Objectives & Risks","Governance & RACI","Control Library",
              "Evidence & Docs","Performance","Calendar","Reference & Glossary","Settings","My Tasks"]:
    if label not in html:
        print("MISSING NAV LABEL:", label)
print("NAV labels check done")

# 3. Confirm original seed collections are preserved
for key in ['"processes"', '"campaigns"', '"awards"', '"submissions"', '"coverage"', '"incidents"',
            '"sbus"', '"evidence"', '"objectives"', '"risks"', '"signoffs"', '"nonconformities"']:
    if key not in html:
        print("MISSING SEED COLLECTION:", key)
print("Seed collections check done")

# 4. Confirm calendar replaced with employee tasks
for term in ["Daily", "Weekly", "Monthly", "Innovative"]:
    if ("\"period\": \"" + term) not in html:
        print("MISSING period:", term)
# count calendar activities (bracket-matched)
cal_start = html.index('"calendar":')
comment = html.index("Sample data builder")
seed_close = html.rindex("};", cal_start, comment)
cal_end = html.rindex("]", cal_start, seed_close) + 1
cal_txt = html[cal_start:cal_end]
try:
    cal = json.loads(cal_txt.split(":", 1)[1])
    print("Calendar parsed OK ->", len(cal), "activities;", sum(1 for c in cal if c.get('category')=='Innovative'), "innovative")
except Exception as e:
    print("CALENDAR PARSE ERROR:", e)

# 5. Confirm profile name is set
print("userName set:", '"userName": "Md. Sabbir Ahmed"' in html)
