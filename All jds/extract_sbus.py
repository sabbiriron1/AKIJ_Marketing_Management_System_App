import openpyxl
from openpyxl import load_workbook

wb = load_workbook(r"C:\Users\ADMiN\AppData\Local\Temp\opencode\kpi_team_v2.xlsx", data_only=True)

# Function tabs (skip hidden/lists/sbu-mapping)
FUNCTION_TABS = ["Brand  Portfolio Management", "Digital Management", "CRM, CEC, E-Com",
                 "PR & Media Management", "Motion & Cinematography", "Creative",
                 "Networking, Partnership & BD", "Strategic Planner & Analysis", "OOH & Activation"]

def col_map(ws):
    m = {}
    for row in ws.iter_rows(min_row=1, max_row=6, values_only=True):
        if any(row):
            for i, v in enumerate(row):
                if v is not None and str(v).strip():
                    m.setdefault(str(v).strip().lower(), i)
            break
    return m

all_sbus = {}
for tab in FUNCTION_TABS:
    if tab not in wb.sheetnames:
        print("MISSING TAB:", tab); continue
    ws = wb[tab]
    m = col_map(ws)
    c_sbu = None
    for k, i in m.items():
        if k == 'sbu' or k.startswith('sbu'):
            c_sbu = i; break
    if c_sbu is None:
        print(f"[{tab}] NO SBU COLUMN found; headers={list(m.keys())[:6]}")
        continue
    sbus = set()
    for row in ws.iter_rows(min_row=3, values_only=True):
        if c_sbu < len(row) and row[c_sbu] is not None and str(row[c_sbu]).strip():
            # SBU cell can contain comma-separated multiple SBUs
            for part in str(row[c_sbu]).split(','):
                p = part.strip().replace('\n', ' ').strip()
                if p:
                    sbus.add(p)
    all_sbus[tab] = sorted(sbus)
    print(f"[{tab}] SBUs: {sorted(sbus)}")

print("\n=== UNION of all SBUs across KPI tabs ===")
union = sorted(set().union(*[set(v) for v in all_sbus.values()]))
for s in union:
    print(" -", s)
print("\nTotal unique SBU strings:", len(union))
