import json, os, datetime, calendar
BASE = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender\All Marketing"

HOLIDAY_DATES = {"2026-12-16","2026-12-25","2027-02-21","2027-03-17","2027-03-26","2027-04-14","2027-05-01","2027-08-15","2027-12-16","2027-12-25","2027-03-09","2027-05-16"}

def is_working(d):
    return not (int(d.strftime("%w")) in (5,6) or d.strftime("%Y-%m-%d") in HOLIDAY_DATES)
def next_working(d):
    x=d; g=0
    while not is_working(x) and g<40: x+=datetime.timedelta(days=1); g+=1
    return x
def occurs(c, day):
    if not is_working(day): return False
    freq=c.get("frequency") or "once"
    sd=datetime.datetime.strptime(c["date"],"%Y-%m-%d").date()
    if freq=="once": return next_working(sd)==day
    if freq=="daily": return day>=sd
    if freq=="weekly":
        if day<sd: return False
        days=set(int(x) for x in c.get("weekdays") or [])
        if not days: days={int(sd.strftime("%w"))}
        for k in range(5):
            cand=day-datetime.timedelta(days=k)
            if int(cand.strftime("%w")) in days:
                if k==0: return True
                if not is_working(cand) and next_working(cand)==day: return True
        return False
    if freq=="monthly":
        md=(day.year-sd.year)*12+(day.month-sd.month)
        if md<0: return False
        last=calendar.monthrange(day.year,day.month)[1]
        nom=datetime.date(day.year,day.month,min(sd.day,last)); eff=next_working(nom)
        if eff.month!=day.month:
            p=datetime.date(day.year,day.month,last)
            while not is_working(p): p-=datetime.timedelta(days=1)
            eff=p
        return eff==day
    return False

bad=0
files=sorted(f for f in os.listdir(BASE) if f.endswith(".html"))
for fn in files:
    html=open(os.path.join(BASE,fn),encoding="utf-8").read()
    cal_start=html.index('"calendar":')
    seed_close=html.rindex("};", cal_start, html.index("Sample data builder"))
    cal_end=html.rindex("]", cal_start, seed_close)+1
    cal=json.loads(html[cal_start:cal_end].split(":",1)[1])
    hrs={}
    for d in range(1,32):
        day=datetime.date(2026,12,d)
        if not is_working(day): continue
        hrs[d]=sum(t.get("hours",0) for t in cal if occurs(t,day))
    mx,mn=max(hrs.values()),min(hrs.values())
    if mn<8 or mx>10:
        bad+=1
        print(f"  OUT OF RANGE {fn}: {mn:.1f}-{mx:.1f}h")
print(f"\n{len(files)} files checked; {bad} outside 8-10h")
