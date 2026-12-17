# -*- coding: utf-8 -*-
import json, os

BASE = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender"
TEMPLATE_PATH = os.path.join(BASE, "All jds", "template.html")
EXTRACTED_PATH = r"C:\Users\ADMiN\AppData\Local\Temp\opencode\employees_extracted.json"
OUT_DIR = os.path.join(BASE, "All Marketing")

with open(TEMPLATE_PATH, encoding="utf-8") as f:
    TEMPLATE = f.read()

with open(EXTRACTED_PATH, encoding="utf-8") as f:
    EXTRACTED = json.load(f)

# Standard Bangladesh public holidays (fixed) + approx Islamic dates
HOLIDAYS = [
    ("2026-12-16", "Victory Day"),
    ("2026-12-25", "Christmas Day"),
    ("2027-02-21", "International Mother Language Day"),
    ("2027-03-17", "Sheikh Mujibur Rahman's Birthday"),
    ("2027-03-26", "Independence & National Day"),
    ("2027-04-14", "Bengali New Year (Pohela Boishakh)"),
    ("2027-05-01", "May Day"),
    ("2027-08-15", "National Mourning Day"),
    ("2027-12-16", "Victory Day"),
    ("2027-12-25", "Christmas Day"),
    ("2027-03-09", "Eid-ul-Fitr (approx — confirm by moon sighting)"),
    ("2027-05-16", "Eid-ul-Adha (approx — confirm by moon sighting)"),
]

# Innovative task "once" dates (working days Dec 2026 - Jan 2027)
INNO_DATES = ["2026-12-14","2026-12-15","2026-12-21","2026-12-23","2026-12-28","2026-12-30","2027-01-04","2027-01-06","2027-01-11","2027-01-13"]

# Each employee: profile fields + schedule. weekly keyed by weekday 0=Sun..4=Thu.
EMPLOYEES = [
# ============ BRAND / PORTFOLIO MANAGEMENT ============
dict(
  name="Rishat Rohan Rahat", enroll="511210", designation="Assistant Manager (Brand Custodian)",
  section="Brand / Portfolio Management", department="Marketing",
  sbu="AKIJ Agro Feed Ltd. (Feed & Breeders)", supervisor="Mohammad Towfique Hasan (CBDO)", location="Corporate HQ, Dhaka",
  purpose="Lead brand management and marketing execution for AKIJ Feed and AKIJ Breeders, keeping all communication, campaigns, activations and dealer/farmer engagement consistent with the brand and aligned with business targets.",
  daily=[("Review & approve brand/campaign assets against guidelines",1.5),
         ("Agency & vendor follow-up on creative/media deliverables",1.5),
         ("Coordinate field marketing with Sales, Technical & Field teams",1.5),
         ("Update campaign tracker, POSM inventory & lead tracking",1.5)],
  weekly={0:[("Annual brand plan & communication calendar upkeep",2.0)],
          1:[("Field BTL / caravan / dealer engagement planning & briefing",2.0)],
          2:[("Digital content, website & e-commerce review",2.0)],
          3:[("Budget planning, vendor invoices & payment coordination",2.0)],
          4:[("Reporting, dashboards, campaign ROI & cost-per-lead",2.0)]},
  monthly=[("Monthly sales & revenue vs target reconciliation",2.0),
           ("Campaign ROI & marketing-led revenue report",2.0)],
  innovative=[("Develop annual brand strategy & integrated plan",2.0),
              ("Design new dealer/farmer engagement & loyalty format",2.0),
              ("Sponsorship / PR / partnership opportunity mapping",2.0)]),
dict(
  name="Tanvir Rahman Ratul", enroll="565578", designation="Officer (Brand Custodian)",
  section="Brand / Portfolio Management", department="Marketing",
  sbu="AKIJ AIR Service Ltd.", supervisor="Mohammad Towfique Hasan (CBDO)", location="Corporate HQ, Dhaka",
  purpose="Act as custodian of the AKIJ AIR brand: protect brand consistency across every customer touchpoint, and plan and execute digital, ATL, BTL and partnership marketing that builds awareness and supports B2C/B2B sales of air tickets, holiday packages and travel services.",
  daily=[("Review creatives, captions, videos & copy before publication",1.5),
         ("Monitor comments, messages & engagement; route issues",1.5),
         ("Execute approved content & campaign calendar items",1.5),
         ("Coordinate with agencies, Sales, Operations & partners",1.5)],
  weekly={0:[("Plan monthly/quarterly brand & campaign calendar",2.0)],
          1:[("Digital/social content & promotional mechanics",2.0)],
          2:[("Partnership & co-branding proposals & follow-up",2.0)],
          3:[("Budget, PR/PO/SRN & vendor bill processing",2.0)],
          4:[("Campaign performance, budget & competitor reports",2.0)]},
  monthly=[("Monthly brand marketing plan & budget preparation",2.0),
           ("Campaign performance & budget utilisation report",2.0)],
  innovative=[("360° campaign concept for seasonal/festival promotion",2.0),
              ("Customer journey improvement ideas (web/WhatsApp/AI)",2.0)]),
dict(
  name="Rakib Chowdhury", enroll="564994", designation="Senior Officer — Brand Marketing",
  section="Brand / Portfolio Management", department="Marketing",
  sbu="Akij Cement (ACCL) & Akij Ispat (AIL)", supervisor="Subrata Kumar Singha", location="Akij House, Corporate HO, Dhaka",
  purpose="Turn Akij Cement's and Akij Ispat's approved brand marketing plans into on-ground results across ATL, BTL, OOH, digital, retail branding, events and activations, while managing vendors, POSM, budgets and documentation.",
  daily=[("Follow up creative/media/print vendors on deliverables",1.5),
         ("Supervise installation & maintenance of billboards/signage/POSM",1.5),
         ("Check materials for brand-guideline compliance",1.5),
         ("Coordinate with Sales, Procurement, Finance & Supply Chain",1.5)],
  weekly={0:[("Campaign/activation planning & agency briefing",2.0)],
          1:[("Market visit & competitor/price/promo field report",2.0)],
          2:[("POSM inventory & distribution to regional sales",2.0)],
          3:[("PR/PO/SRN, vendor bills & budget tracker update",2.0)],
          4:[("MIS, campaign status & brand/market reports",2.0)]},
  monthly=[("Monthly campaign tracker & dashboard update",2.0),
           ("Post-campaign evaluation & improvement plan",2.0)],
  innovative=[("New OOH / retail branding & activation concepts",2.0),
              ("POSM / gift / dealer-gate concept & value engineering",2.0)]),
dict(
  name="Md. Mobassher Hasan", enroll="568857", designation="Officer, Marketing",
  section="Brand / Portfolio Management", department="Marketing",
  sbu="ACEL (ORCA)", supervisor="Mohammad Towfique Hasan (CBDO)", location="Corporate HQ, Dhaka",
  purpose="Build ORCA's brand and customer strategy: ideal customer profile, campaign concepts, loyalty and showroom experience, digital/CRM planning, plus day-to-day execution of activities against revenue targets.",
  daily=[("Brief designers/agencies & coordinate revisions",1.5),
         ("Prepare, schedule & publish social posts per calendar",1.5),
         ("Run & monitor paid media boosts; track performance",1.5),
         ("Vendor follow-up & showroom POSM/branding coordination",1.5)],
  weekly={0:[("Update marketing task tracker & activity calendar",2.0)],
          1:[("Campaign activity cycle (budget, brief, execution)",2.0)],
          2:[("PR/PO, GRN/SRN, bill processing & payment tracking",2.0)],
          3:[("Showroom coordination & staff briefing on offers",2.0)],
          4:[("Weekly/monthly reports (activity, leads, spend)",2.0)]},
  monthly=[("Monthly activity & lead/sales reporting",2.0),
           ("Budget & activity list revision vs revenue target",2.0)],
  innovative=[("Design loyalty / referral / influencer campaign concept",2.0),
              ("Showroom launch concept & activation plan",2.0),
              ("ICP / persona & customer journey audit",2.0)]),
dict(
  name="Tamjid Haque", enroll="574369", designation="Deputy Manager — Brand",
  section="Brand / Portfolio Management", department="Marketing",
  sbu="Akij Essential (Noodles)", supervisor="Mohammad Towfique Hasan (CBDO)", location="Corporate HQ, Dhaka",
  purpose="Develop, launch, establish and grow the company's noodles brand through brand strategy, product innovation, impactful marketing campaigns and sustainable business growth — managing the full brand lifecycle.",
  daily=[("Monitor brand sales, market share, distribution & KPIs",1.5),
         ("Coordinate campaign execution with agencies",1.5),
         ("Cross-functional coordination (Sales, SCM, R&D, QA, Production)",1.5),
         ("Review campaign materials & ensure brand consistency",1.5)],
  weekly={0:[("Market visit & competitor monitoring",2.0)],
          1:[("Packaging & communication management",2.0)],
          2:[("Consumer insights & market research coordination",2.0)],
          3:[("Budget & agency/vendor management",2.0)],
          4:[("Reporting, presentations & recommendations",2.0)]},
  monthly=[("Monthly brand performance report",2.0),
           ("Marketing ROI evaluation & strategic recommendations",2.0)],
  innovative=[("Brand strategy & positioning development",2.0),
              ("NPD concept & consumer preference study",2.0),
              ("GTM / launch plan for the noodles brand",2.0)]),

# ============ CREATIVE ============
dict(
  name="Md. Toazzem Hossain", enroll="567431", designation="AGM — Cluster Head of Creative Management",
  section="Creative", department="Marketing",
  sbu="AKIJ Resource (Multi-SBU)", supervisor="Mohammad Towfique Hasan (CBDO)", location="Corporate HQ, Dhaka",
  purpose="Lead cluster-wide creative strategy, campaign platforms and creative operations — driving brand transformation, AI/creative technology, quality standards and team capability across all SBUs.",
  daily=[("Review, prioritise & assign daily creative briefs",1.5),
         ("Track job status, deadlines, revisions & delivery",1.5),
         ("Quality-check outputs for accuracy & brand compliance",1.5),
         ("Stakeholder coordination & project progress comms",1.5)],
  weekly={0:[("Cluster creative strategy & campaign platforms",2.0)],
          1:[("People & workload management (attendance, allocation)",2.0)],
          2:[("Vendor/budget administration & production follow-up",2.0)],
          3:[("KPI/SLA monitoring & turnaround reporting",2.0)],
          4:[("Management review & creative dashboard update",2.0)]},
  monthly=[("Monthly creative performance & KPI review",2.0),
           ("Creative operating model & workflow improvement",2.0)],
  innovative=[("Annual cluster creative strategy & roadmap",2.0),
              ("AI & creative technology pilot / implementation",2.0)]),
dict(
  name="Arman Islam Jibon", enroll="568864", designation="Senior Officer — Creative Management",
  section="Creative", department="Marketing",
  sbu="AKIJ Resource", supervisor="Apu Roy (Cluster Head of Creative)", location="Corporate HQ, Dhaka",
  purpose="Develop new creative ideas, designs and visual solutions for marketing campaigns and brand promotion, and deliver regular social, print and digital artwork to brand standards on time.",
  daily=[("Design social posts, banners, brochures & flyers",2.0),
         ("Prepare print & digital artwork to brand guidelines",1.5),
         ("Make revisions, resizes & updates from feedback",1.5),
         ("Coordinate with teams/vendors; organise design files",1.0)],
  weekly={0:[("Develop new creative concepts for campaigns",2.0)],
          1:[("Create unique branding & packaging designs",2.0)],
          2:[("Explore design trends & AI tools",2.0)],
          3:[("Prepare presentations & corporate design materials",2.0)],
          4:[("Weekly delivery review & file archive",2.0)]},
  monthly=[("Monthly creative asset library update",2.0)],
  innovative=[("Propose new creative strategy & visual solutions",2.0)]),
dict(
  name="Apu Roy", enroll="571637", designation="Senior Manager — Cluster Head of Creative Management",
  section="Creative", department="Marketing",
  sbu="AKIJ Resource (Multi-SBU)", supervisor="Mohammad Towfique Hasan (CBDO)", location="Corporate HQ, Dhaka",
  purpose="Lead the creative cluster: annual creative strategy, brand transformation, campaign concepts, creative operating model and team capability, with quality, SLA and budget discipline across SBUs.",
  daily=[("Receive, review, prioritise & assign daily briefs",1.5),
         ("Track status, deadlines, revisions & delivery",1.5),
         ("Quality check & brand compliance review",1.5),
         ("Routine business support & stakeholder coordination",1.5)],
  weekly={0:[("Creative strategy & campaign platforms",2.0)],
          1:[("People & workload management",2.0)],
          2:[("Vendor/budget administration & production follow-up",2.0)],
          3:[("KPI/SLA & turnaround monitoring",2.0)],
          4:[("Management reporting & creative dashboard",2.0)]},
  monthly=[("Monthly creative performance review",2.0),
           ("Workflow / operating model improvement",2.0)],
  innovative=[("Brand transformation & design systems",2.0),
              ("AI / creative technology pilot",2.0)]),
dict(
  name="Md. Amirul Islam", enroll="1297", designation="Assistant Manager — Creative Management",
  section="Creative", department="Marketing",
  sbu="Akij Cement Company Ltd.", supervisor="Apu Roy (Cluster Head of Creative)", location="Corporate HQ, Dhaka",
  purpose="Develop new creative ideas, unique designs and creative strategies to strengthen brand identity, and deliver regular social, print and digital artwork to brand guidelines on time.",
  daily=[("Design social posts, banners, brochures & flyers",2.0),
         ("Prepare print & digital artwork to brand guidelines",1.5),
         ("Make revisions, resizes & updates from feedback",1.5),
         ("Coordinate with teams/vendors; organise design files",1.0)],
  weekly={0:[("Develop new creative concepts for campaigns",2.0)],
          1:[("Create unique branding & packaging designs",2.0)],
          2:[("Explore design trends & AI tools",2.0)],
          3:[("Prepare presentations & corporate design materials",2.0)],
          4:[("Weekly delivery review & file archive",2.0)]},
  monthly=[("Monthly creative asset library update",2.0)],
  innovative=[("Develop innovative creative strategy for brand identity",2.0)]),
dict(
  name="Md Jahadul Islam", enroll="571908", designation="Deputy Manager — Creative",
  section="Creative", department="Marketing",
  sbu="Multiple SBUs of AR", supervisor="Md. Fuad Hasan (Manager, Creative)", location="Corporate HQ, Dhaka",
  purpose="Develop innovative design concepts, infographics and publication layouts for corporate communication — turning complex information and achievements into engaging visual stories while ensuring brand consistency.",
  daily=[("Create corporate graphics & promotional designs",2.0),
         ("Newsletter layout & infographic production",2.0),
         ("Publication layout (magazines, brochures, reports)",2.0)],
  weekly={0:[("Creative concept development for corporate comms",2.0)],
          1:[("Visual storytelling & infographic innovation",2.0)],
          2:[("Design trend research & AI tool exploration",2.0)],
          3:[("Brand visual enhancement & consistency",2.0)],
          4:[("Deadline/quality review & file archive",2.0)]},
  monthly=[("Monthly publication & newsletter design review",2.0)],
  innovative=[("Annual report / publication design concept",2.0),
              ("Newsletter concept modernisation",2.0)]),
dict(
  name="Md. Mamun Rana", enroll="572084", designation="Assistant Manager — Creative",
  section="Creative", department="Marketing",
  sbu="Akij Mediplex Ltd.", supervisor="Apu Roy (Cluster Head of Creative)", location="Corporate HQ, Dhaka",
  purpose="Manage and deliver effective creative designs and visual communication for marketing activities, ensuring brand consistency, quality and timely execution across digital and print media.",
  daily=[("Design social posts, digital ads, banners & brochures",2.0),
         ("Adapt designs into sizes & formats for platforms",1.5),
         ("Prepare print-ready artwork & quality checks",1.5),
         ("Coordinate with departments & vendors",1.0)],
  weekly={0:[("Develop new creative concepts & campaign ideas",2.0)],
          1:[("Design trend research & recommendations",2.0)],
          2:[("Explore AI tools & improve workflows",2.0)],
          3:[("Creative direction & cost-effective solutions",2.0)],
          4:[("Task tracking, deadlines & approval submission",2.0)]},
  monthly=[("Monthly asset library & file maintenance",2.0)],
  innovative=[("Improve creative workflows & templates",2.0)]),

# ============ MOTION & CINEMATOGRAPHY ============
dict(
  name="Md. Asif Hassan", enroll="564304", designation="Assistant Manager — Motion & Cinematography",
  section="Motion & Cinematography", department="Marketing",
  sbu="AKIJ Resource", supervisor="Apu Roy (Cluster Head of Creative)", location="Shanta Tower, Level 10",
  purpose="Develop high-quality visual and multimedia content across digital and traditional platforms — motion graphics, video production, videography, photography and digital media — for branding, marketing and corporate communication.",
  daily=[("Create motion graphics, animations & multimedia content",2.0),
         ("Produce & edit short/long-form video content",2.0),
         ("Post-production (motion design, color, audio sync)",1.5),
         ("Maintain & organise digital media assets",0.5)],
  weekly={0:[("Plan & execute videography / video shoots",2.0)],
          1:[("Develop creative concepts & storyboards",2.0)],
          2:[("Ensure brand consistency & visual standards",2.0)],
          3:[("Research emerging trends & tools",2.0)],
          4:[("Final delivery & asset organisation",2.0)]},
  monthly=[("Monthly content & asset review and archive",2.0)],
  innovative=[("Explore 3D motion / VFX concepts",2.0)]),
dict(
  name="Mahmudul Hasan", enroll="564216", designation="Senior Officer — Motion & Cinematography",
  section="Motion & Cinematography", department="Marketing",
  sbu="AKIJ Resource", supervisor="Apu Roy (Cluster Head of Creative)", location="Corporate HQ, Dhaka",
  purpose="Develop and manage innovative visual communication, motion graphics, multimedia production and digital advertising creatives that strengthen brand identity and support marketing objectives across digital, print and outdoor media.",
  daily=[("Create motion graphics, animations & multimedia",2.0),
         ("Produce promo videos, reels & short-form content",2.0),
         ("Capture, edit & retouch photographs",1.0),
         ("Resize & optimise assets for platforms",1.0)],
  weekly={0:[("Update LED billboard & digital screen content",2.0)],
          1:[("Prepare Google Display Ads & HTML5 banners",2.0)],
          2:[("Explore new visual styles & storytelling",2.0)],
          3:[("Implement AI tools & workflow improvements",2.0)],
          4:[("Maintain project files, source & assets",2.0)]},
  monthly=[("Monthly creative support review",2.0)],
  innovative=[("Develop interactive HTML5 / ad format innovation",2.0)]),
dict(
  name="Anol Donald Rodrick", enroll="573169", designation="Assistant Manager — Motion & Cinematography",
  section="Motion & Cinematography", department="Marketing",
  sbu="AKIJ Agro Feed Ltd. (AAFL)", supervisor="AAFL Marketing Lead / CBDO", location="Corporate HQ, Dhaka",
  purpose="Create corporate AVs, customer success stories, event coverage and AI-based video content for Agro Feed — concept, script, videography, editing, motion graphics and color grading — supporting brand and promotional goals.",
  daily=[("Produce AI reels & short-form video content",2.0),
         ("Scriptwriting & storyboard development",1.5),
         ("Video editing (transitions, sound, music)",1.5),
         ("Motion graphics & titles",1.0)],
  weekly={0:[("Corporate AV production",2.0)],
          1:[("Customer success story / case-study video",2.0)],
          2:[("Event videography & photography",2.0)],
          3:[("Color grading & final output / QC",2.0)],
          4:[("Content modification & revision",2.0)]},
  monthly=[("Monthly video content review & archive",2.0)],
  innovative=[("Protein / Amish Academy AV concept",2.0),
              ("Veterinary doctor farm-visit video concept",2.0)]),

# ============ STRATEGIC PLANNING & ANALYSIS ============
dict(
  name="Md. Sabbir Ahmed", enroll="566332", designation="Manager — Strategic Planner",
  section="Strategic Planning & Analysis", department="Marketing",
  sbu="AKIJ Resource", supervisor="Mohammad Towfique Hasan (CBDO)", location="Dhaka, Bangladesh",
  purpose="Support AKIJ Resource's long-term growth by converting vision into practical strategies, business cases, performance dashboards and execution plans; analysing market, competitor and financial signals to identify opportunities and risks.",
  daily=[("Monitor monthly KPIs, dashboards & scorecards",1.5),
         ("Coordinate Sales/Brand/Finance/SC on strategy execution",1.5),
         ("Track implementation progress & escalate risks",1.5),
         ("Management reporting & brand-equity documentation",1.5)],
  weekly={0:[("Long-term & annual strategy & growth initiatives",2.0)],
          1:[("Market, competitor & customer trend analysis",2.0)],
          2:[("Business case & financial impact analysis",2.0)],
          3:[("KPI, dashboard & scorecard design",2.0)],
          4:[("Go-to-market & strategy playbook support",2.0)]},
  monthly=[("Monthly KPI & dashboard reporting",2.0),
           ("Business process & performance gap analysis",2.0)],
  innovative=[("Business case & strategic recommendation",2.0),
              ("Analytics / BI learning & knowledge sharing",2.0)]),
dict(
  name="Zobaeer Mahmood", enroll="572393", designation="Senior Officer — Strategic Planning & Analysis",
  section="Strategic Planning & Analysis", department="Marketing",
  sbu="AKIJ Resource", supervisor="Md. Sabbir Ahmed (Manager, Strategic Planning)", location="Corporate HQ, Dhaka",
  purpose="Provide market, customer and competitor intelligence: survey planning and execution, comparative analysis, competitor briefs and benchmark reports that feed strategic planning and management discussions.",
  daily=[("Collect & consolidate market/competitor/SBU data",1.5),
         ("Validate data (completeness, consistency, duplicates)",1.5),
         ("Stakeholder coordination & data-request follow-up",1.5),
         ("Maintain repository & source references",1.5)],
  weekly={0:[("Survey planning & questionnaire design",2.0)],
          1:[("Survey execution & field coordination",2.0)],
          2:[("Comparative market & competitor analysis",2.0)],
          3:[("Competitor briefs & intelligence reports",2.0)],
          4:[("Periodic benchmarking & intelligence updates",2.0)]},
  monthly=[("Monthly market intelligence summary",2.0),
           ("Survey data processing & reporting",2.0)],
  innovative=[("Opportunity & risk identification report",2.0),
              ("Event-driven intelligence update",2.0)]),
dict(
  name="Md. Abir Ul Islam", enroll="572684", designation="Senior Officer — Strategic Planner",
  section="Strategic Planning & Analysis", department="Marketing",
  sbu="AKIJ Resource", supervisor="Md. Sabbir Ahmed (Manager, Strategic Planning)", location="Corporate HQ, Dhaka",
  purpose="Lead market and competitor synthesis, marketing strategy development, annual planning, budget/P&L planning, KPI formulation, ROMI preparation and quality assurance of strategic outputs across AKIJ Resource SBUs.",
  daily=[("Prepare recurring MIS reports & KPI trackers",1.5),
         ("Collect, validate & reconcile ERP/CRM/finance datasets",1.5),
         ("Cross-functional coordination & follow-up",1.5),
         ("Maintain decision/action log & reporting calendar",1.5)],
  weekly={0:[("Market/competitor synthesis & strategy development",2.0)],
          1:[("Self-service dashboard / analytical tool development",2.0)],
          2:[("Process automation & reporting solutions",2.0)],
          3:[("ROMI summary & campaign analysis",2.0)],
          4:[("Management review & governance/record-keeping",2.0)]},
  monthly=[("Monthly ROMI summary & review",2.0),
           ("Annual planning & budget/P&L consolidation",2.0)],
  innovative=[("BI / AI / digital initiative support",2.0),
              ("Data-driven business recommendation",2.0)]),

# ============ OOH & ACTIVATION ============
dict(
  name="Utpal Roy", enroll="559879", designation="Assistant Manager — OOH & Activation",
  section="OOH & Activation", department="Marketing",
  sbu="AKIJ Resource", supervisor="Mohammad Towfique Hasan (CBDO)", location="Akij House, Corporate HO, Dhaka",
  purpose="Lead and execute event activation and Out-of-Home (OOH) marketing: corporate events, BTL activations, outdoor media, promotional merchandise, budgets, procurement coordination, vendors and project documentation.",
  daily=[("Collect OOH requisitions, verify sites & quotations",1.5),
         ("Coordinate approvals, production & installation",1.5),
         ("Monitor OOH assets & update central records",1.5),
         ("Coordinate with Sales/Creative/SCM/Procurement/Finance",1.5)],
  weekly={0:[("Event / activation planning & briefs",2.0)],
          1:[("Budget tracking & expenditure monitoring",2.0)],
          2:[("PR/PO/GRN/MRR/SRN & vendor bill processing",2.0)],
          3:[("Vendor selection, negotiation & onboarding",2.0)],
          4:[("Project status & budget utilisation reports",2.0)]},
  monthly=[("Monthly OOH asset & inventory record update",2.0),
           ("Post-event / campaign report",2.0)],
  innovative=[("New event / activation / OOH concepts",2.0),
              ("Promotional merchandise concept & value engineering",2.0)]),

# ============ DIGITAL MANAGEMENT ============
dict(
  name="Mosaraf Hossain", enroll="572085", designation="Senior Officer — Digital Management",
  section="Digital Management", department="Marketing",
  sbu="Nextjobz, Akij Air, Akij Ready Mix, Akij Automobiles, Benzol, Akij Feed, Akij Shipping",
  supervisor="Head of Digital Management", location="AKIJ Resource Head Office, Dhaka",
  purpose="Run paid and organic digital marketing across Meta, Google, LinkedIn and TikTok — campaign execution, budget monitoring, performance optimisation, tracking and reporting for assigned business units.",
  daily=[("Run Meta/Google/LinkedIn/TikTok campaigns",1.5),
         ("Manage & monitor advertising budgets & delivery risks",1.5),
         ("Check CTR/CPC/CPA/CPL/ROAS & conversions daily",1.5),
         ("Organic social publishing & community engagement",1.5)],
  weekly={0:[("A/B testing & experimentation setup",2.0)],
          1:[("Campaign optimisation & conversion-rate optimisation",2.0)],
          2:[("Tracking maintenance & QA (GA4/GTM/Pixel/UTM)",2.0)],
          3:[("Agency & vendor coordination",2.0)],
          4:[("Weekly performance review & repository",2.0)]},
  monthly=[("Monthly business-wise & campaign-wise reports",2.0),
           ("Dashboard & reporting template development",2.0)],
  innovative=[("Digital strategy support & funnel analysis",2.0),
              ("Insights & recommendations for management",2.0)]),
]

def build_tasks(emp):
    tasks = []
    n = 0
    def add(**kw):
        nonlocal n
        t = {"id": "t%d" % n, "category": "Repetitive", "frequency": "once", "weekdays": [], "date": "2026-01-01", "hours": 1, "kpi": ""}
        t.update(kw)
        tasks.append(t); n += 1

    for title, hours in emp["daily"]:
        add(title=title, hours=hours, frequency="daily", date="2026-01-01")
    for wd, items in sorted(emp["weekly"].items()):
        for title, hours in items:
            add(title=title, hours=hours, frequency="weekly", weekdays=[int(wd)], date="2026-01-01")
    # monthly tasks on the 24th and 26th
    m_dates = ["2026-01-24", "2026-01-26"]
    for i, (title, hours) in enumerate(emp["monthly"]):
        add(title=title, hours=hours, frequency="monthly", date=m_dates[i % len(m_dates)])
    # innovative (once) tasks spread across available dates
    for i, (title, hours) in enumerate(emp["innovative"]):
        d = INNO_DATES[i % len(INNO_DATES)]
        add(title=title, hours=hours, category="Innovative", frequency="once", date=d)
    return tasks

def build_seed(emp):
    ex = EXTRACTED.get(emp["name"], {})
    kpis = ex.get("kpis", [])
    # normalise kpi objects
    kpi_list = []
    for k in kpis:
        kpi_list.append({
            "kpi": k.get("kpi",""), "bsc": k.get("bsc",""), "weight": k.get("weight"),
            "def": k.get("def"), "objective": k.get("objective"), "direction": k.get("direction"),
            "target": k.get("target"), "srf": k.get("srf"), "uom": k.get("uom"),
        })
    profile = {
        "name": emp["name"], "enroll": emp["enroll"], "designation": emp["designation"],
        "department": emp["department"], "section": emp["section"], "sbu": emp["sbu"],
        "supervisor": emp["supervisor"], "location": emp["location"], "purpose": emp["purpose"],
        "kpis": kpi_list,
    }
    seed = {
        "profile": profile,
        "tasks": build_tasks(emp),
        "holidays": [{"date": d, "name": n} for d, n in HOLIDAYS],
        "theme": "light",
    }
    return seed

os.makedirs(OUT_DIR, exist_ok=True)
count = 0
for emp in EMPLOYEES:
    seed = build_seed(emp)
    html = TEMPLATE.replace("/*__SEED__*/", json.dumps(seed, ensure_ascii=False))
    fname = emp["name"] + ".html"
    with open(os.path.join(OUT_DIR, fname), "w", encoding="utf-8") as f:
        f.write(html)
    print("OK  %-26s %s tasks (%s)" % (emp["name"], len(seed["tasks"]), emp["designation"]))
    count += 1

print("\nGenerated %d files -> %s" % (count, OUT_DIR))
