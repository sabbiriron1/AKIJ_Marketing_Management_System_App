# -*- coding: utf-8 -*-
"""Fix stale hardcoded '34 businesses' text -> 13 brands (gateway + dashboard)."""
import os

BASE = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender"

REPLACEMENTS = [
    # gateway pageHead description
    ("34 businesses across 7 sectors + cross-SBU Digital", "13 brands across 5 sectors"),
    # gateway stat card
    ("34 businesses + cross-SBU Digital", "13 brands"),
    # dashboard gateway KPI card
    ("34 businesses + Digital", "13 brands"),
]

targets = [os.path.join(BASE, "index.html"), os.path.join(BASE, "v2.0", "index.html")]
targets += [os.path.join(BASE, "All Marketing", f) for f in os.listdir(os.path.join(BASE, "All Marketing")) if f.endswith(".html")]

for t in targets:
    with open(t, encoding="utf-8") as f:
        s = f.read()
    before = s
    for old, new in REPLACEMENTS:
        s = s.replace(old, new)
    if s != before:
        with open(t, "w", encoding="utf-8") as f:
            f.write(s)
        print("OK", os.path.basename(os.path.dirname(t)) + "/" + os.path.basename(t))
print("Done")
