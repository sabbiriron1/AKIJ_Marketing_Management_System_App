# -*- coding: utf-8 -*-
"""Limit the Brand Custodian Gateway (state.sbus) + SBU_OPTIONS to the 13 brands
actually managed per the KPI sheet (Brand/Portfolio Management tab)."""
import os, json

BASE = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender"

# 13 brands — name, sector, custodian (co-owners), gateway status
BRANDS = [
  {"name": "AAFL", "sector": "Agro & Food", "gateway": "Active",
   "custodian": "Rishat Rohan Rahat · Md. Moinuddin Pavel"},
  {"name": "ACCL", "sector": "Building Materials", "gateway": "Active",
   "custodian": "Subrata Kumar Singha · Rakib Chowdhury · Md. Nasim Uddin · Mohammed Rizwan Abedin"},
  {"name": "AEL", "sector": "Essentials / FMCG", "gateway": "Active",
   "custodian": "Md. Abul Hasnath Mazumder (Brand Lead) · Farisa Ruman Dana · Tamjid Haque · Fardan Hasan"},
  {"name": "AIL", "sector": "Building Materials", "gateway": "Active",
   "custodian": "Md Rasel · MD. Siam Sarowar · Rakib Chowdhury"},
  {"name": "APDL", "sector": "Building Materials", "gateway": "Activate",
   "custodian": "AYM Mushfiqur Rahman · Mohammed Rizwan Abedin"},
  {"name": "APFML", "sector": "Building Materials", "gateway": "Activate",
   "custodian": "Subrata Kumar Singha"},
  {"name": "ARMCL", "sector": "Building Materials", "gateway": "Active",
   "custodian": "Md. Nasim Uddin · Subrata Kumar Singha · Mohammed Rizwan Abedin"},
  {"name": "Akij Air", "sector": "Mobility / Consumer", "gateway": "Active",
   "custodian": "Tanvir Rahman Ratul · MD. Khairul Islam"},
  {"name": "Akij Mediplex", "sector": "Healthcare", "gateway": "Active",
   "custodian": "Abhijit Das · Imtiaz Rahman"},
  {"name": "Akij Pharmacy", "sector": "Healthcare", "gateway": "Active",
   "custodian": "Faiza Afrin Haque"},
  {"name": "Benzol", "sector": "Mobility / Consumer", "gateway": "Active",
   "custodian": "Subrata Kumar Singha"},
  {"name": "ORCA", "sector": "Mobility / Consumer", "gateway": "Active",
   "custodian": "Saydur Rahman Khan · Md. Mobassher Hasan"},
  {"name": "Tyre", "sector": "Mobility / Consumer", "gateway": "Activate",
   "custodian": "Subrata Kumar Singha"},
]

def build_sbus_json():
    sbus = []
    for i, b in enumerate(BRANDS, 1):
        active = b["gateway"] == "Active"
        sbus.append({
            "id": "sbu-%02d" % i, "no": i, "name": b["name"], "sector": b["sector"],
            "custodian": b["custodian"], "gateway": b["gateway"],
            "gate": "G4" if active else "G0",
            "guide": active, "icp": active, "kb": active, "audit": active,
            "kpiTemplate": "L1 / N1 / ER / SR / pSoV", "notes": "",
        })
    j = json.dumps(sbus, indent=2, ensure_ascii=False)
    lines = j.split("\n")
    return "\n".join([lines[0]] + ["  " + ln for ln in lines[1:]])

def new_sbu_options():
    names = [b["name"] for b in BRANDS]
    return ("const SBU_OPTIONS = [\n"
            "  'Enterprise (Group level)',\n"
            + "\n".join("  '%s'," % n for n in names) +
            "\n];")

def apply_brand_limit(src):
    # 1. replace SBU_OPTIONS
    start = src.index("const SBU_OPTIONS = [")
    end = src.index("];", start) + 2
    src = src[:start] + new_sbu_options() + src[end:]

    # 2. replace state.sbus array
    sbus_start = src.index('"sbus": [')
    campaigns_start = src.index('"campaigns": [')
    src = src[:sbus_start] + '"sbus": ' + build_sbus_json() + ',\n  ' + src[campaigns_start:]
    return src

if __name__ == "__main__":
    targets = [os.path.join(BASE, "index.html"),
               os.path.join(BASE, "v2.0", "index.html")]
    targets += [os.path.join(BASE, "All Marketing", f) for f in os.listdir(os.path.join(BASE, "All Marketing")) if f.endswith(".html")]
    for t in targets:
        with open(t, encoding="utf-8") as f:
            s = f.read()
        s = apply_brand_limit(s)
        with open(t, "w", encoding="utf-8") as f:
            f.write(s)
        print("OK", os.path.basename(os.path.dirname(t)) + "/" + os.path.basename(t))
    print("\nApplied 13-brand limit to", len(targets), "files")
