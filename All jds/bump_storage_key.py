# -*- coding: utf-8 -*-
"""Bump the localStorage key so the browser drops the stale 34-SBU cached state."""
import os, re

BASE = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender"

targets = [os.path.join(BASE, "index.html"), os.path.join(BASE, "v2.0", "index.html")]
targets += [os.path.join(BASE, "All Marketing", f) for f in os.listdir(os.path.join(BASE, "All Marketing")) if f.endswith(".html")]

for t in targets:
    with open(t, encoding="utf-8") as f:
        s = f.read()
    before = s
    # hub / v2.0 key
    s = s.replace("'akij_marketing_mms_v1'", "'akij_marketing_mms_v2'")
    # per-employee keys
    s = re.sub(r"('akij_mkt_tracker_\d+_)v1'", r"\1v2'", s)
    if s != before:
        with open(t, "w", encoding="utf-8") as f:
            f.write(s)
        print("OK  bumped:", os.path.basename(os.path.dirname(t)) + "/" + os.path.basename(t))
print("Done")
