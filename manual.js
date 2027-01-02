/* =========================================================================
   Admin Manual: the illustrated handbook in Admin Panel → Manual.
   Loaded after the main app script. One chapter per section of the system:
   what it is for, who uses it, a drawn screen or flow with numbered parts,
   the steps, a worked example, what the admin does there, and fixes.

   This file is public (the site serves it), so every name, ID and figure in
   it is made up. Never put real people, targets or results in an example.
   To change the text, edit the CH list below. ** ** makes text bold.
   ========================================================================= */
(function () {
  'use strict';
  if (window.MANUAL || typeof VIEWS === 'undefined') return;
  const M = window.MANUAL = { cur: 'start', q: '' };
  try { M.cur = sessionStorage.getItem('mms_manual') || 'start'; } catch (e) { /* ignore */ }

  const f = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const pin = n => n ? `<span class="mn-pin">${n}</span>` : '';

  /* ---------- drawing kit ---------- */
  /* boxes joined by arrows: [title, small text, tone] */
  const flow = (steps, cap) => `<figure class="mn-fig"><div class="mn-flow">${steps.map((s, i) => `<div class="mn-step t-${s[2] || 'p'}"><span class="mn-no">${i + 1}</span><b>${f(s[0])}</b><small>${f(s[1] || '')}</small></div>`).join('<span class="mn-arr" aria-hidden="true"></span>')}</div>${cap ? `<figcaption>${f(cap)}</figcaption>` : ''}</figure>`;
  /* a drawn screen; parts carry numbered pins, explained under it */
  const part = {
    tabs: p => `<div class="mn-tabs">${p.tabs.map((t, i) => `<span class="${i === (p.on || 0) ? 'on' : ''}">${f(t)}</span>`).join('')}</div>`,
    stats: p => `<div class="mn-stats">${p.stats.map(s => `<div class="t-${s[2] || 'n'}"><small>${f(s[0])}</small><b>${f(s[1])}</b></div>`).join('')}</div>`,
    bar: p => `<div class="mn-bar">${p.bar.map(b => b[0] === '+' ? `<span class="mn-btn">${f(b.slice(1))}</span>` : `<span class="mn-in">${f(b)}</span>`).join('')}</div>`,
    form: p => `<div class="mn-form">${p.form.map(r => `<div><small>${f(r[0])}</small><span>${f(r[1])}</span></div>`).join('')}</div>`,
    table: p => `<div class="mn-scroll"><table><thead><tr>${p.table.map(c => `<th>${f(c)}</th>`).join('')}</tr></thead><tbody>${p.rows.map(r => `<tr>${r.map(c => `<td>${cell(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
    cols: p => `<div class="mn-cols">${p.cols.map(c => `<div><small>${f(c[0])}</small>${c.slice(1).map(x => `<span>${f(x)}</span>`).join('')}</div>`).join('')}</div>`,
    bars: p => bars(p.bars),
    note: p => `<div class="mn-note">${f(p.note)}</div>`
  };
  /* {g:Approved} draws a green label: g green, a amber, r red, p blue, v purple, n grey */
  const cell = c => f(c).replace(/\{([garpvn]):([^}]+)\}/g, '<span class="mn-tag t-$1">$2</span>');
  const bars = list => `<div class="mn-bars">${list.map(b => `<div><span>${f(b[0])}</span><i><em class="t-${b[3] || 'p'}" style="width:${b[1]}%"></em></i><b>${f(b[2])}</b></div>`).join('')}</div>`;
  const screen = (title, parts, legend) => `<figure class="mn-fig"><div class="mn-win"><div class="mn-top"><i></i><i></i><i></i><b>${f(title)}</b><small>Sample screen</small></div><div class="mn-body">${parts.map(p => {
    const k = Object.keys(part).find(x => p[x]);
    return `<div class="mn-part">${pin(p.n)}<div class="mn-pc">${part[k](p)}</div></div>`;
  }).join('')}</div></div>${legend ? `<ol class="mn-legend">${legend.map(l => `<li>${f(l)}</li>`).join('')}</ol>` : ''}</figure>`;
  /* one bar cut into shares: [label, share, tone] */
  const stack = (list, cap) => `<figure class="mn-fig"><div class="mn-stack">${list.map(s => `<span class="t-${s[2]}" style="flex:${s[1]}"><b>${s[1]}</b></span>`).join('')}</div><ul class="mn-key">${list.map(s => `<li><i class="t-${s[2]}"></i>${f(s[0])} <b>${s[1]}</b></li>`).join('')}</ul>${cap ? `<figcaption>${f(cap)}</figcaption>` : ''}</figure>`;
  /* who may do what: yes / no / some text */
  const grid = (cols, rows, cap) => `<figure class="mn-fig"><div class="mn-scroll"><table class="mn-grid"><thead><tr>${cols.map(c => `<th>${f(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => i ? `<td class="${c === 'Yes' ? 'y' : c === 'No' ? 'x' : ''}">${c === 'Yes' ? '✓ Yes' : c === 'No' ? '– No' : cell(c)}</td>` : `<th scope="row">${f(c)}</th>`).join('')}</tr>`).join('')}</tbody></table></div>${cap ? `<figcaption>${f(cap)}</figcaption>` : ''}</figure>`;
  /* boxes in levels, top to bottom */
  const tree = (levels, cap) => `<figure class="mn-fig"><div class="mn-tree">${levels.map(l => `<div>${l.map(b => `<span class="t-${b[1] || 'n'}">${f(b[0])}</span>`).join('')}</div>`).join('<i class="mn-down" aria-hidden="true"></i>')}</div>${cap ? `<figcaption>${f(cap)}</figcaption>` : ''}</figure>`;

  /* ---------- the chapters ----------
     g group, t title, v page to open, who, p purpose, fig drawings, steps, ex [title, lines], admin, fix [[problem, answer]] */
  const CH = [];
  const add = (id, g, t, o) => CH.push(Object.assign({ id, g, t }, o));

  add('start', 'Start here', 'How the system fits together', {
    who: 'Every admin, first',
    p: 'The MMS records what the Marketing department plans, does, proves and earns. People log work in the Calendar and report KPIs; supervisors approve; scores and dashboards are worked out from those approved records.',
    fig: [flow([['Plan', 'Activities in the Calendar', 'p'], ['Do and prove', 'Mark Done, add an evidence link', 'p'], ['Approve', 'Supervisor signs off in Notifications', 'a'], ['Report', 'My KPIs and Marketing Led Revenue', 'v'], ['Score', 'One MMS score: effectiveness + efficiency', 'g'], ['Review', 'Control Tower, Office of the CBDO', 'g']], 'Work moves from left to right. A gap early on, such as missing evidence, shows as a low score later.'),
      tree([[['Admin Panel (you)', 'v']], [['People and roles', 'p'], ['Organogram', 'p'], ['KPIs and targets', 'p'], ['Process flow', 'p']], [['What each person sees', 'n'], ['Who appears where', 'n'], ['What is scored', 'n'], ['System Architecture animation', 'n']]], 'What you set in the Admin Panel decides what everyone else sees.')],
    steps: ['Read **Roles and access** next. Most questions you get will be about who can see or change something.',
      'Use **The admin’s month** as your routine.',
      'Open a chapter when you need it. Each one has a numbered picture, the steps, an example and common problems.'],
    ex: ['One piece of work, start to finish', ['Nila (sample employee) adds “Dealer meet, Brand X” to her Calendar: objective **Revenue**, 4 hours, sign-off **Tareq**.', 'On the day she marks it **Done** and pastes the photo folder link as evidence.', 'Tareq gets a notification and presses **Approve**.', 'The People Scorecard now counts it as done, on time, with evidence and approved first time.', 'Nila reports the linked KPI in **My KPIs** at month end.']],
    admin: ['Admins can add, change and remove records in every register and every function.', 'Admins cannot edit the audit log, and nobody can see another person’s password.'],
    fix: [['A menu item from this manual is missing for someone', 'That page is not open to their role. See Roles and access.']]
  });

  add('roles', 'Start here', 'Roles and access', {
    v: 'users', who: 'System Admin',
    p: 'Each person has one role and one function. Together they decide which pages open and what can be changed. The database enforces this, so hiding a button is never the only protection.',
    fig: [grid(['Role', 'Sees', 'Own calendar', 'Function registers', 'Shared registers', 'Users & Roles'], [
      ['Employee', 'Own function and shared pages', 'Yes', 'Own function, items they logged', 'No', 'No'],
      ['Function Lead', 'Own function and shared pages', 'Yes, and the team’s', 'Own function, incl. team’s items', 'MarTech Stack only', 'No'],
      ['Strategic Oversight', 'Everything', 'Yes', 'Own function', 'Yes', 'No'],
      ['Leadership (view)', 'Everything', 'No', 'No', 'No', 'No'],
      ['System Admin', 'Everything', 'Yes', 'Every function', 'Yes', 'Yes']], 'Members of Strategic Planning can also change every function’s registers, and the CBDO can send tasks and sign off. The System Admin can decide every approval along with the supervisor, except their own.')],
    steps: ['Decide the **function** first: it opens that function’s workspace.', 'Then pick the **role** with the least access that still lets the person do the job.', 'Set both in **Users & Roles**. The change is saved at once and works the next time they load the page.'],
    ex: ['Choosing a role', ['Samira joins the Creative team as a designer: function **Creative**, role **Employee**.', 'Three months later she runs the team: change the role to **Function Lead**. Her function stays the same.', 'A director only wants to read results: role **Leadership (view)**.']],
    admin: ['Keep the number of System Admins small. They can change everyone’s access.', 'A company address that is not on the list signs in with a read-only guest view and cannot see KPIs or the organogram.'],
    fix: [['“Not available for your role”', 'The page belongs to another function or role. Change the role only if the person needs that page for their job.'], ['Role changed but nothing happened', 'Ask the person to reload the page.']]
  });

  add('month', 'Start here', 'The admin’s month', {
    who: 'System Admin',
    p: 'The same few jobs come back every month. This is when to do them.',
    fig: [flow([['Every week', 'New joiners, leavers, problem reports, audit log', 'p'], ['Before day 27', 'Check every person has KPIs and targets', 'a'], ['Day 27', 'Marketing Led Revenue and KPIs of this month open', 'g'], ['Day 28', 'Marketing Led Revenue of Brand and PR is due', 'v'], ['To day 26', 'People report, supervisors approve', 'g'], ['After approval', 'Lock approved KPIs, check Team scores', 'n']], 'The KPI opening day is 27 unless you change it in KPI Responses → KPI settings.')],
    steps: ['**Every working day:** run **2 Daily Backup.bat** in the safety folder, then open the **Health** tab. See the chapter Daily backup and safety kit.', '**Weekly:** run **3 Test a Backup.bat**, ask MAYA “open reports”, and look through Users & Roles → Audit log.',
      '**By day 26:** open Employee KPIs. Everyone should have KPIs whose weights add up to 100%.',
      '**Day 27:** send everyone the month’s request from **Email Center → Report request**.',
      '**Day 28:** open Marketing Led Revenue and look at “Who has reported”. Remind anyone still missing.',
      '**From day 27 to 26:** open KPI Responses, filter by **Pending**, and remind people. Clear the bell’s **All approvals** if a supervisor is away.',
      '**After approvals:** My KPIs → Month lock → **Lock approved KPIs**.'],
    ex: ['January, for example', ['From **27 January** people can report January’s KPIs. They have until **26 February**.', 'January’s Marketing Led Revenue also opens on **27 January**, and is due by **28 January**.', 'Once supervisors have approved, you lock January.']],
    admin: ['Both open on the 27th: revenue is due by the 28th, KPIs can be reported until the 26th of the next month.', 'People need more time? Extend that month in **Email Center → Report request → Deadlines**.'],
    fix: [['Someone missed the KPI window', 'If “Lock KPIs of months that have ended” is on, only the System Admin can still change that month. Edit it for them in KPI Responses.']]
  });

  add('jobs', 'Start here', 'Common jobs: joiner, leaver, transfer', {
    v: 'users', who: 'System Admin',
    p: 'Complete checklists for changes in the team, so nothing is left half done.',
    fig: [flow([['Users & Roles', '+ Person: name, ID, email, function, role', 'p'], ['Supervisor', 'Choose who approves their work', 'a'], ['Organogram', 'Add or fill the position', 'p'], ['Employee KPIs', 'KPIs, weights, monthly targets', 'v'], ['First sign-in', 'Start day is set by itself', 'g']], 'A new joiner, in order.')],
    steps: ['**Joiner:** Users & Roles → **+ Person**. Then Admin Panel → Organogram → add them or fill the vacant position. Then Employee KPIs → pick them → enter KPIs. For a Brand Custodian, also tag them on their brand in the Brand Custodian Gateway; for another revenue role, Marketing Led Revenue → **Edit coverage**.',
      '**Supervisor:** choose them in **+ Person**, or later in the **Supervisor** column of Users & Roles. Until it is set, leave and movement go to the System Admin, and KPI reports go to Strategic Planning and the System Admin.',
      '**Leaver:** Users & Roles → untick **Active**. They lose access and their history stays. If they supervised anyone, filter by **No supervisor** and give those people a new one. Then empty their box in the Organogram, remove them from their brand in the Brand Custodian Gateway and tag their successor there.',
      '**Transfer:** change the function and supervisor (and role if needed), move their box in the Organogram, then review their KPIs.'],
    ex: ['Faruk joins the Digital team', ['Users & Roles → **+ Person**: Faruk (sample), ID 900001, his company email, function **Digital**, role **Employee**, supervisor **Samira**.', 'Organogram: open the vacant box “Digital Executive” and choose Faruk as the system user.', 'Employee KPIs: three KPIs with weights 50, 30 and 20, which add up to 100%.', 'Tell him to open the site and use **Continue with Google** with his company account.']],
    admin: ['Untick **Active** instead of looking for a delete button: scores, approvals and evidence must remain readable.'],
    fix: [['The new person cannot sign in', 'Check the email spelling in Users & Roles, that **Active** is ticked, and that they use the company account, not a personal Gmail.'], ['A new person’s approvals come to me', 'No supervisor is set for them. Set one in Users & Roles → Supervisor.']]
  });

  add('arch', 'Home pages', 'System Architecture', {
    v: 'architecture', who: 'Everyone',
    p: 'The page that explains the MMS to everyone, from a new employee to management. It shows how daily work connects to the three objectives: Revenue, Market Share and Brand Equity.',
    fig: [screen('System Architecture', [{ n: 1, tabs: ['Objectives', 'How it runs', 'User journey', 'How people are evaluated', 'Revenue · Share · Equity', 'MarTech'] }, { n: 2, cols: [['Marketing Led Revenue', 'Click the card'], ['Market Share', 'Click the card'], ['Brand Equity', 'Click the card']] }, { n: 3, note: 'Animated flow: Employee → Calendar → Sign-off → Scorecard' }],
      ['Six tabs. **How people are evaluated** has sliders to try a sample score.', 'The three objectives. The **Marketing Led Revenue** card opens its own architecture in a pop-up.', 'The animated flow. You change its boxes and steps in Admin Panel → Process Architecture.'])],
    steps: ['Start on **Objectives** and click a card to show what drives it. Choose the **Month** above the diagram: the Marketing Led Revenue card shows what was achieved against the target.', 'Open **How it runs** and press a step to highlight its path.', 'In the middle of the circle, press the MMS to open **MMS system architecture**. Its lower part, **Where the work comes from**, shows how the Role Profile and JD become KPIs, tasks and activities, with an example.', 'Use **User journey** to show one role’s month: Employee, Team lead, Strategic Planner, CBDO or MD.', 'Tell people to read **Know Your MMS**: a manual that shows each person only their own pages and duties, with MAYA.'],
    ex: ['Presenting to management in five minutes', ['Objectives → Marketing Led Revenue card → the pop-up shows who reports and who approves.', 'User journey → **CBDO**.', 'How people are evaluated → move “Evidence attached” to 0% and watch the sample score fall.']],
    admin: ['Edit the flow in **Admin Panel → Process Architecture**. If your own saved flow does not show the step **Create the work** (Role Profile and JD), add it there, or press **Reset to standard**, which replaces your changes. The part **Where the work comes from** is always shown.', 'On **Know Your MMS** you can choose **Show the manual of** to check what another team reads. Other people see only their own.', 'Marketing Led Revenue counts itself: the same total as **All brands** on the Marketing Led Revenue page (approved reports and those waiting for the CBDO), against the Brand team’s targets in **Employee KPIs**. It opens on the latest month with revenue. Everyone sees the month’s total, not what each brand achieved.', 'Market share and brand health on **Revenue · Share · Equity** are changed only by Strategic Planning and the System Admin. Every employee can see them.'],
    fix: [['The Marketing Led Revenue card shows “--”', 'Run supabase/mlr_month_total.sql in Supabase.'], ['“No figures yet”', 'The revenue, share and brand health figures have not been loaded into the database by Strategic Planning.']]
  });

  add('tower', 'Home pages', 'Control Tower', {
    v: 'dashboard', who: 'Everyone; it is the home page after sign-in',
    p: 'The home page. It greets each person by name, says which brands and SKUs they have access to, and shows what to do next. Supervisors and management also see the department cards.',
    fig: [screen('My work', [{ n: 1, note: 'Good morning, Nadia Rahman · You have access to ACCL as Brand Custodian' }, { n: 2, stats: [['Effectiveness', '34 / 50', 'g'], ['Efficiency', '40 / 50', 'g'], ['Marketing Led Revenue', '62%', 'a']] }, { n: 3, cols: [['Dealer visits', '3 done · 1 planned · 5 needed'], ['Visit 5 dealers', 'Today · 100200-K7Q2XM · Update']] }, { n: 4, stats: [['Due today', '2', 'p'], ['Overdue', '0', 'g'], ['Live campaigns', '3', 'g'], ['MarTech live', '6 / 9', 'p']] }],
      ['The greeting follows the time of day. The brands of a custodian come from the Gateway; those of other teams from their profile.', 'The scorecard of this month, and Marketing Led Revenue against the target. **Waiting to approve** means it counts already and the CBDO has not decided yet.', 'How many activities each KPI needs this month, with your calendar activities under it. **Update** opens the pop-up.', 'Practical counts from the person’s own calendar and brands. **Average weekly time** and **Working days this month** show how long this person was signed in to the MMS; 8 hours are 1 working day.']),
      screen('Update activity (the pop-up)', [{ n: 1, form: [['Status', 'Done'], ['Hours spent', '2'], ['KPI this supports', 'Dealer visits'], ['Task objective', 'Revenue']] }, { n: 2, form: [['What was done', 'Visited 5 dealers, 2 new orders'], ['Evidence link', 'https://drive…']] }],
      ['Where the work stands and which KPI it supports. Repeating work also asks for which date.', 'Needed when the status is Done. Tick **This work has no evidence to link** only when there is none.']),
      screen('Team & department (supervisors and management)', [{ n: 1, tabs: ['My work', 'Team & department'] }, { n: 2, stats: [['Gateway active', '10 / 13', 'g'], ['Campaign ID coverage', '92%', 'g'], ['Process charters', '4 / 11', 'a']] }],
      ['Supervisors have both tabs. Other employees see only **My work**.', 'Cards counted from the registers. A low card means the register needs work, not this page. The CBDO, Strategic Planning and the System Admin also see the average weekly time and the working days of the whole department, without names.'])],
    steps: ['Answer **New for you** first: receive assigned tasks, accept or decline meetings, add evidence that was asked for.', 'Press **Update my work** at the top. It opens every activity of today, then every late one of this month, one after another.', 'The list shows **today first**, then the latest late work of this month. Open work of last month is folded under “from last month”. Work of December 2026 is not listed; it was the test month.', 'Fill in the pop-up and press **Save and next**. It is saved in the calendar and sent to the sign-off person.', 'In **Activities needed for each KPI**, press **Add activity** beside a KPI marked “Plan … more”.'],
    ex: ['A KPI with a target of 5 dealer visits', ['3 visits are done and 1 is planned, so the card says **Plan 1 more**.', 'Press **Add activity**, choose the date and save. The card changes to **Planned**.']],
    admin: ['Nothing is typed on this page. Brands come from the Gateway or the profile, KPIs from KPI setup.', 'A KPI counted in numbers with a target up to 30 needs one activity for each. Other KPIs need at least one activity. Revenue KPIs fill in from the Marketing Led Revenue reports.', 'To count a MarTech tool for certain brands only, edit it in MarTech Stack and tick **brand(s) using it**.'],
    fix: [['“No brand is tagged to you yet”', 'Tag the person on their brand in Brand / Portfolio Management → Brands & SKUs.'], ['Activities are listed under “Choose a KPI for these activities”', 'Press **Update** and choose the KPI. For work that belongs to no KPI choose **Other work**.'], ['A department card shows 0 or —', 'The register behind it is empty.']]
  });

  add('cbdo', 'Home pages', 'Office of the CBDO', {
    v: 'cbdo', who: 'The CBDO, Strategic Planning, leadership, System Admin',
    p: 'The CBDO’s own workspace: the department’s KPI (combined from everyone’s scores), direct reports, their done and due work, and the sign-offs waiting.',
    fig: [screen('Office of the CBDO', [{ n: 1, stats: [['Department KPI', '72.5 / 100', 'g'], ['Effectiveness', '35.0 / 50', 'p'], ['Efficiency', '37.5 / 50', 'v'], ['People scored', '24 of 30', 'a']] }, { n: 2, table: ['Employee', 'Done / due', 'MMS score', 'Band'], rows: [['Tareq (sample)', '18 / 20', '78.0', '{g:Strong}'], ['Samira (sample)', '9 / 16', '52.5', '{p:Adequate}']] }],
      ['The department’s result, consolidated from the people scored.', 'Direct reports: the people whose recorded supervisor is the CBDO.'])],
    steps: ['Open the page and check **People scored**: people without done work are not scored yet.', 'Look for direct reports with a large gap between done and due.', 'Open the bell to handle sign-offs that wait for the CBDO.'],
    ex: ['Why is the department at 72.5?', ['24 of 30 people are scored. The figure combines their scores.', 'Samira has 9 of 16 activities done: a reminder to her helps more than any setting.']],
    admin: ['The page needs one active person with the function **Office of the CBDO** in Users & Roles.'],
    fix: [['“No CBDO profile yet”', 'Add the CBDO in Users & Roles with the function Office of the CBDO.'], ['A direct report is missing', 'Set the CBDO as their supervisor in Users & Roles.']]
  });

  add('org', 'Home pages', 'People Management', {
    v: 'org', who: 'Strategic Planning, the CBDO and above, System Admin',
    p: 'The organogram as everyone allowed can see it: positions, who holds them, vacancies, and a profile for each system user.',
    fig: [screen('People Management', [{ n: 1, stats: [['Positions', '40'], ['In post', '34', 'g'], ['Vacant', '6', 'a'], ['System users', '30', 'p']] }, { n: 2, tabs: ['Organogram', 'People list'] }, { n: 3, cols: [['Unit: Digital', 'Samira · Head'], ['Reports', 'Faruk · Executive', 'Vacant · Analyst']] }],
      ['Counts from the organogram.', 'The chart, or the same people as a list.', 'Click a system user to open their profile. Vacant positions stay visible.'])],
    steps: ['Open the chart and find the unit.', 'Click a person for their profile: job, supervisor and JD.', 'As admin, press **Change the organogram** to edit it.'],
    ex: ['How many people to recruit?', ['The card shows 6 vacant positions of 40, so 85% are filled.', 'Scroll the chart to see which units they belong to.']],
    admin: ['Editing happens in Admin Panel → Organogram. This page is for reading.'],
    fix: [['A person is shown but cannot be clicked', 'Their box is not linked to a system user. Edit the box and choose them under “Person who is a system user”.']]
  });

  add('people', 'Home pages', 'People Scorecard', {
    v: 'people', who: 'Each person sees what their role allows',
    p: 'The **MMS score** of each person, out of 100: effectiveness (50) + efficiency (50). It is worked out from KPIs, activities, sign-offs and task orders. It starts at 0 each month and grows with each day’s work.',
    fig: [stack([['KPI achievement', 25, 'g'], ['Linked to an objective', 10, 'p'], ['Approved work', 10, 'v'], ['Innovation', 5, 'a']], 'Effectiveness, 50 points: did the work matter?'),
      stack([['Work finished', 20, 'g'], ['On time', 15, 'p'], ['Evidence', 5, 'v'], ['Right first time', 5, 'a'], ['Quick response', 5, 'n']], 'Efficiency, 50 points: was it done well and on time? MMS score = effectiveness + efficiency: 35 and 37.5 give 72.5. Grace points and showcause points are then added or taken off, between 0 and 100.'),
      screen('Bands', [{ bars: [['Exemplary', 100, '80 and above', 'g'], ['Strong', 80, '65 to 79', 'g'], ['Adequate', 65, '50 to 64', 'p'], ['Developing', 50, '35 to 49', 'a'], ['Weak', 35, 'below 35', 'r']] }])],
    steps: ['Choose the month and, if you like, a function.', 'Read the band, then the **Flags** column, which says what pulls the score down.', 'Open the person to see where points were lost, and how to win points again.', 'Press the **trophy** at the top for the leaderboard: the top 10 of the month and the top 20 of the year, with their badges.'],
    ex: ['Evidence attached (5 points)', ['Nila finished 20 activities; 16 have evidence.', '16 ÷ 20 = 80%, and 80% of 5 points = **4 points**.', 'Adding the four missing links brings it to 5.']],
    admin: ['Run **supabase/mms_score.sql** once. Without it, KPI achievement, grace points and the leaderboard are off.', 'The leaderboard is counted quietly, at most once an hour, while someone from Strategic Planning, the CBDO or a System Admin has the MMS open. Nobody presses anything.', 'A full month is counted on at least **12 activities**, so one finished activity cannot win the month. Only approved leave lowers it.', '**From January 2027, late work gives no points.** An activity finished after its date counts as not done. “Finished” means the day someone marks the activity **Done** in the MMS. Work finished on time but marked the next day counts as late, so update on the same day. Moving a date that has passed does not help. Everyone is counted from the first day of the month, also people who sign in later. A deadline extended by the System Admin for Marketing Led Revenue is respected.', 'A month closes after the last day of its KPI report. Then scores, places and badges are final. A year needs at least 3 closed months.', 'All rules are written in Governance & RACI → **Points & Rewards**.', 'Scoring starts on the person’s **start day** (Users & Roles). Move it if someone signed in and then went on leave.', 'From January 2027, a month with done work that lacks an evidence link is capped at **80**, unless the activity is marked “No evidence needed”.', 'Approved leave days are not counted. Movement is working time and is counted.'],
    fix: [['“Not scored yet”', 'The person has no done work in that month, or their start day is later.'], ['The score fell without new work', 'New activities were added to the month, a sign-off was returned for revision, or a showcause was not defended. **My KPIs → MMS score** shows the exact reason.']]
  });

  add('mlr', 'Home pages', 'Marketing Led Revenue', {
    v: 'mlr', who: 'Brand Custodians and PR report; supervisors approve; Strategic Planning and management read',
    p: 'The monthly revenue that marketing brought in, per brand. A brand with SKUs reports each SKU, and its total is their sum. **Brand (offline and digital together) + PR = Marketing Led Revenue.** Digital does not report; each Digital member gets the sum of the brands they are responsible for.',
    fig: [tree([[['Brand: offline + digital', 'p'], ['PR', 'v']], [['Supervisor approves', 'a']], [['Brand total = Brand + PR', 'g']], [['Brand KPI: Brand + PR', 'n'], ['PR KPI: PR only', 'n'], ['Everyone else: sum of their brands, target too', 'n']]], 'Approved figures count in KPIs. Figures waiting for the CBDO count at once, marked “Waiting to approve”.'),
      screen('Marketing Led Revenue', [{ n: 1, bar: ['January', '+Submit report', 'Detailed ROMI sheet'] }, { n: 2, table: ['Brand', 'Offline + digital', 'PR', 'Total'], rows: [['Brand A', '{g:Approved} 2,00,000', '{g:Approved} 50,000', '2,50,000'], ['Brand B', '{a:Waiting for sign-off} 1,00,000', '{n:Not sent}', '0']] }, { n: 3, bar: ['Edit coverage', 'Calculation settings', 'Key for the Google ROMI sheet'] }],
        ['Pick the month. The submit button shows only for people who report.', 'Who has reported. Click a figure to see its activities and evidence.', 'Set-up, visible only to the System Admin.'])],
    steps: ['From the 27th the form opens by itself when a Brand Custodian or PR member signs in. **Later** closes it; the **Submit** button on this page opens it again.', '**Brand Custodian:** for each brand enter total sales, gross profit %, the sales of each zone (they must match the total) and the expense of each registered campaign and offer. With no campaign details, tick **Direct entry** and give the revenue, an evidence link and a note. **Recruitment** works from a customer sales table.', '**PR:** one row per brand with its revenue, and one evidence link for the whole report. For a brand with SKUs, PR gives one amount for the whole brand **or** an amount for each SKU, not both.', 'The supervisor opens Notifications → **Sign-off** and approves, asks for a revision, or rejects.', 'Approved figures go straight into each person’s Marketing-Led Revenue KPI. When the supervisor is the **CBDO**, the figure is added at once and marked **Waiting to approve**; it is taken out again if the CBDO sends it back or rejects it.', '**Admin, for any supervisor:** on the Marketing Led Revenue page open a report that waits and press **Approve for** (the supervisor’s name), **Revision** or **Reject**. The report shows who decided.'],
    ex: ['Brand ROMI, with sample figures', ['Estimated revenue 10,00,000 BDT; revenue traced to campaigns 8,00,000 BDT. The **larger** counts: 10,00,000.', 'Gross profit 25% → 2,50,000 BDT.', 'This month’s cost 2,00,000 BDT.', 'ROMI = (2,50,000 − 2,00,000) ÷ 2,00,000 = **25%**. That is above the 20% bar, so the verdict is **Profitable**.']],
    admin: ['**Edit coverage** decides which brands a person reports or adds up. Saving replaces the person’s whole list, so tick every brand they should keep. A brand includes all its SKUs; tick one SKU for somebody who works only on that one.', '**Calculation settings:** credit % (60) and the Profitable bar (20%). They apply to new submissions.', '**Key for the Google ROMI sheet** is a secret. Give it only to whoever maintains that sheet.', 'Coverage also decides the target of every team except Brand and PR: it is the Brand targets of their brands added up.'],
    fix: [['“Set up the Demarcation Register first”', 'The brand has no zones yet. Add them in Brand → Demarcation Register, or tick **Direct entry** for this month.'], ['A Brand Custodian has no Submit button', 'No brand is ticked for them in Edit coverage, or another month is selected.'], ['A figure is not in the KPI yet', 'It waits for a supervisor other than the CBDO. The KPI table shows it under Waiting. It counts as soon as that supervisor, or a System Admin, approves it.'], ['Marked late', 'It was sent after the 28th. It still counts once approved.']]
  });

  add('kpi', 'Home pages', 'My KPIs', {
    v: 'kpi', who: 'Every employee; supervisors approve; Strategic Planning and admins lock',
    p: 'Where people report each KPI for the month, with the activities and evidence behind it, and where supervisors approve them.',
    fig: [flow([['Submitted', 'The person sends the KPI', 'p'], ['Approved', 'The supervisor accepts it', 'g'], ['Locked', 'Month closed, final', 'n']], 'If the supervisor asks for a revision, the person corrects it and it goes back to Submitted. Both sides have 3 working days, then it is escalated.'),
      screen('My KPIs', [{ n: 1, tabs: ['Submit KPIs', 'Previous KPIs', 'MMS score', 'Team approvals', 'CBDO’s KPI', 'Marketing Team KPI', 'Team scores', 'Month lock'] }, { n: 2, form: [['KPI', 'DG-S01: Qualified leads'], ['Target', '200'], ['Weight', '30%'], ['Achievement', '180']] }, { n: 3, table: ['Activity', 'Start', 'End', 'Evidence link'], rows: [['Lead campaign, Brand X', '3 Jan', '28 Jan', 'https://…']] }, { n: 4, bar: ['+Submit KPI report'] }],
        ['The last tabs show only for Strategic Planning, the CBDO and System Admins.', 'One card per KPI, with its target and weight.', 'The work behind the result. One row with one good link is enough.', 'Can be sent again any time until the month closes.']),
      stack([['Effectiveness', 50, 'g'], ['Efficiency', 50, 'p']], 'The MMS score. Approved KPIs give up to 25 of the 50 effectiveness points.')],
    steps: ['**Employee:** fill in the achievement, add activities with links, press **Submit KPI report**. The score of each KPI and the **Total KPI score** in the bottom bar change while typing.', '**CRM’s Customer Acquisition KPI:** nobody in CRM types it. It is the sum of the Customer Acquisition figures the Brand team submitted, against the sum of the Brand team’s targets. Change a brand target and CRM’s follows. The weight stays CRM’s own.', '**Marketing Led Revenue KPI:** nobody types it. A report sent in Marketing Led Revenue becomes the achievement by itself once the supervisor approves it. When the supervisor is the **CBDO** it counts at once, marked **Waiting to approve**.', '**Supervisor:** Team approvals → approve one KPI, or the person’s whole report with **Approve all**, or ask for a revision with a note. To give **grace points** for good work the system cannot count, open **MMS score**, write the points and the reason, and press **Save**. The score can reach 100, never more.', '**Admin or Strategic Planning:** Month lock → choose the month → **Lock approved KPIs**. To correct a locked KPI, write a reason and press **Reopen**.',
      '**KPI score:** for each KPI, achievement ÷ target (never above 100%) × weight; the sum is the KPI score. **Previous KPIs** shows it for every month. Once approved, it gives up to 25 points of the MMS score.',
      '**CBDO’s KPI:** the CBDO’s own six KPIs, in the same columns as HR’s KPI sheet. Only the CBDO, System Admins and Strategic Planning see this tab, and each of them can submit. Type the **Actual**, evidence link and data source, then press **Submit KPIs**. The CBDO can do this while the month is open. Admins and Strategic Planning can do it for any month, enter the **Supervisor Achievement**, and change KPIs, weights and targets with **Edit KPI details**. **Download Excel** gives HR’s format back.',
      '**Marketing Team KPI:** section scores, the team score and each person’s KPI score. They fill in from the employees’ reports and are **Provisional** until everyone has reported every KPI, then **Final**. Nobody types a figure there. Click a person to open their KPI submission: figures, activities with evidence links, plans and approval status, read only.',
      '**Excel:** **Download Excel report** on **Marketing Team KPI**, or in Admin Panel → KPI Responses, gives the whole report in the KPI sheet’s format. Each person gets their own with **Download my KPIs (Excel)** in Previous KPIs.'],
    ex: ['How one KPI scores', ['Target 200 leads, achieved 180: 180 ÷ 200 = **90%**.', 'Weight 30%: 90% × 30 = **27 points** of the 100 KPI points.', 'Had Nila reached 240, the KPI would still give 30: each KPI is capped at its weight.', 'If her KPI scores add up to 85%, her **KPI score** is 85%.', 'Once approved, 85% gives 85% × 25 = **21.25 points** of her effectiveness in the MMS score.']],
    admin: ['A supervisor going away can name a **delegate** from their own team on Team approvals for up to 90 days.', 'Friday and Saturday are not working days in the 3-day limit. Public holidays are not excluded yet.'],
    fix: [['“No KPIs set for you yet”', 'Add them in Admin Panel → Employee KPIs.'], ['“KPI weights not set up”', 'Run the KPI score SQL once in Supabase. The weights of the sections and of the CBDO’s KPIs are kept there.'], ['Marketing Team KPI names a person with no target', 'Set the target in Admin Panel → Employee KPIs. Until then that KPI counts as 0.'], ['The Marketing Led Revenue KPI is empty', 'The report is not sent or not approved yet. Its supervisor approves it in Notifications → **Sign-off**. The brands come from Marketing Led Revenue → **Edit coverage**.'], ['Reporting is closed', 'It opens on day 27 of the month and stays open to the 26th of the next month.'], ['Approved KPIs only partly count', 'Once approvals are recorded for a month, only approved KPIs count. The rest wait for the supervisor.']]
  });

  add('notices', 'Home pages', 'Email Center: notices', {
    v: 'requests', who: 'System Admin, Strategic Planning and the CBDO send to anyone; a supervisor sends to their own team; every employee receives',
    p: 'Sends a custom notice to everyone, whole functions or chosen people. It works like **Assign task**, but it only informs: nothing is added to a calendar or task list.',
    fig: [flow([['Write', 'Title and message', 'p'], ['Choose', 'Everyone, functions or people', 'p'], ['They get it', 'Bell, Control Tower and desktop notice', 'g'], ['Follow up', 'Who opened it, remind the rest', 'a']], 'One notice, from writing to follow-up.'),
      screen('Email Center', [{ n: 1, tabs: ['Custom notice', 'Report request', 'Sent notices'] }, { n: 2, form: [['Title', 'Office closed on Friday'], ['Who gets it', 'Creative, and 2 people']] }, { n: 3, bar: ['+Send notice', 'Send notice and email'] }],
        ['The three parts of the Email Center.', 'The notice and who gets it. The number of people shows before you send.', 'Sends it inside the MMS, or also prepares an email in your own mail.'])],
    steps: ['Open **Email Center → Custom notice** and write a title and message.', 'Choose **All employees**, or tick functions and search for people. Someone ticked twice still gets it once.', 'Press **Send notice**. For email too, press **Send notice and email**, then open Gmail or Outlook, paste the message and send.', 'Open **Sent notices** to see who has opened it. **Remind who has not opened it** sends it again to the others only. **Withdraw** takes it off everyone’s page.'],
    ex: ['Office closed', ['You send “Office closed on Friday” to all employees.', 'Each person sees a number on the bell and the notice on their Control Tower until they press **Got it** or open it in the bell.', 'In the afternoon 12 people have not opened it. You press **Remind who has not opened it**.']],
    admin: ['A System Admin sees the notices of every sender. Other senders see their own.', 'Each person can send 30 notices a day, with 120 characters in the title and 3,000 in the message. A reminder can be sent once an hour.', 'MMS does not send email itself: the email goes from your own mailbox. Someone without an email on file still gets the notice in MMS.'],
    fix: [['“Custom notices are not switched on yet”', 'Run supabase/notices.sql in Supabase.'], ['Someone did not get it', 'They are not active in Users & Roles, or were not in the chosen functions or people. See the list in Sent notices.'], ['No desktop notice', 'Each person turns on desktop notices once, with the button inside the bell.']]
  });

  add('requests', 'Home pages', 'Email Center: report request', {
    v: 'requests', who: 'Strategic Planning and System Admin send; everyone who gets it reports',
    p: 'Asks people to send their Marketing Led Revenue and KPIs for a month, and shows who has done it. Each person gets the steps for their own role.',
    fig: [flow([['Choose', 'Month, and everyone or some teams', 'p'], ['Send', 'It appears in the bell and on the Control Tower', 'p'], ['People report', 'Each part ticks itself when it is sent', 'g'], ['Follow up', 'See who is still missing', 'a']], 'One request, from sending to follow-up.'),
      screen('Email Center: Report request', [{ n: 1, form: [['Reports for', 'December 2026'], ['Who gets it', 'All Marketing']] }, { n: 2, note: 'Dear colleague, please submit your December 2026 reports in AR MMS…' }, { n: 3, bar: ['+Send in MMS', 'Send by email'] }],
        ['From day 27 the current month is chosen for you.', 'The message. You can change it before sending.', 'Sends it inside the MMS. You can also send it by email, with the guide PDF attached by hand.'])],
    steps: ['On day 27 open **Email Center → Report request** and check the month.', 'Choose everyone or some teams, read the message and send.', 'For email, download the guide PDF, copy the formatted message and send it from your own mail.', 'Open the request later to see who has sent what.', '**To extend a deadline:** in **Deadlines** at the top press **Extend** beside the month and report, choose the new last day and save. **Back to normal** undoes it.'],
    ex: ['December', ['On 27 December you send the December request to all of Marketing.', 'A Brand Custodian sees two parts: Marketing Led Revenue, then KPIs. A Creative member sees KPIs only.', 'The card on their Control Tower goes away once everything is sent.']],
    admin: ['Only a System Admin can extend a deadline, up to three months ahead, for everyone at once. Until the new day the month stays open, also next to the new month, and nothing sent is marked late. Marketing Led Revenue already marked late is corrected.', 'Example: December’s Marketing Led Revenue is normally due by 28 December. Extend it to 5 January, and a report sent on 4 January is on time.', 'The guide inside the request and the PDF use the same words. When a form changes, both need the change.'],
    fix: [['Someone did not get it', 'Their team was not chosen, or they are not active in Users & Roles. Someone who has already sent everything gets it once, with every part ticked.'], ['The email has too many addresses', 'Copy the addresses into Bcc, as the page suggests.']]
  });

  add('tasks', 'Home pages', 'My Tasks', {
    v: 'tasks', who: 'Every employee',
    p: 'A person’s job description as a list of tasks, split into **Innovative** and **Repetitive** work. The Calendar picks its activities from this list.',
    fig: [screen('My Tasks', [{ n: 1, bar: ['+Task'] }, { n: 2, table: ['✦ Innovative work', 'Frequency', 'Hours', 'Owner'], rows: [['Test a new lead form', 'One-time', '6', 'Nila']] }, { n: 3, table: ['Repetitive work', 'Frequency', 'Hours', 'Owner'], rows: [['Weekly lead report', 'Weekly', '2', 'Nila']] }],
      ['Adds a task. It then appears in the Calendar’s task list.', 'New ideas and improvements. Full Innovation marks need 30% or more of done hours here.', 'Routine work.'])],
    steps: ['Press **+ Task** and describe it in one line.', 'Choose Innovative or Repetitive, the frequency and the hours.', 'Go to Calendar and schedule it.'],
    ex: ['Right category', ['“Send the weekly report” is **Repetitive**.', '“Build a dashboard so the report is no longer needed” is **Innovative**.']],
    admin: ['Aim for 8 to 10 planned hours per working day (Sunday to Thursday).', 'Tasks for a new joiner can be added after they sign in.'],
    fix: [['A task is missing in the Calendar’s list', 'Add it here first; the Calendar only offers existing tasks.']]
  });

  add('calendar', 'Home pages', 'Calendar', {
    v: 'calendar', who: 'Every employee; supervisors can open their team’s',
    p: 'The heart of the system. Every activity is planned here, marked done here, and carries the evidence that the scores rely on.',
    fig: [screen('Add calendar activity', [{ n: 1, form: [['Task', 'Weekly lead report'], ['Date', '15 January'], ['Frequency', 'Weekly'], ['Hours', '2']] }, { n: 2, form: [['Task objective', 'Revenue'], ['Task category', 'Repetitive'], ['KPI it supports', 'DG-S01']] }, { n: 3, form: [['Evidence link', 'https://drive…'], ['No evidence needed', '☐']] }, { n: 4, form: [['Owner', 'Nila'], ['Sign-off', 'Tareq (my supervisor)'], ['Status', 'Done']] }],
      ['What, when and how long. Use a date range for work over several days.', 'Why it matters. Work with no objective counts only half.', 'Proof: a link that opens. Tick the box only when proof makes no sense.', 'Who approves it, and where it stands: Not started, In progress, Done or Blocked.']),
      flow([['Mark Done', 'with evidence', 'p'], ['Sign-off person notified', 'under the bell', 'a'], ['Decision', 'Approve, Revision or Reject', 'a'], ['Scorecard', 'updated', 'g']])],
    steps: ['Press **+ Activity** and fill in the four parts above.', 'On the day, open the activity and set the status to **Done**.', 'Paste the evidence link and save. The sign-off person is notified.', 'If a revision comes back, correct it and press **Resubmit** in Notifications → My reviews.'],
    ex: ['A month-end report that repeats', ['Task “Monthly newsletter”, frequency **Monthly**, pattern **Last N days of every month**, number of days **5**.', 'It now appears on the last five days of each month without adding it again.']],
    admin: ['Every activity has its own ID, such as 100200-K7Q2XM: the employee’s enroll, then six letters or numbers. It is shown in the calendar, My Tasks, the Control Tower, team activity lists and sign-offs, and never changes. Press **Find by ID** on the Calendar to open one.', 'Use **Search employee…** at the top to open another person’s calendar. You can read it; only the person and their Function Lead can change it.', 'The calendar avoids Fridays, Saturdays and the public holidays in Reference & Glossary, so keep that list current.'],
    fix: [['Done, but not counted as on time', 'It was marked done after its date.'], ['A link does not count as evidence', 'It must begin with http or https and open for the supervisor. Check the file’s sharing.']]
  });

  add('meetings', 'Home pages', 'Meetings', {
    v: 'meetings', who: 'Anyone signed in',
    p: 'Call a meeting with whole functions or chosen people. Each person is notified and it appears in their calendar, where it counts as Innovative work.',
    fig: [screen('Call a meeting', [{ n: 1, form: [['Title', 'Monthly brand review'], ['Date', '20 January'], ['Start', '11:00'], ['Duration', '1 hour']] }, { n: 2, form: [['Online or offline', 'Offline'], ['Meeting room', 'Conference Room 2'], ['Place', 'Head office, 5th floor']] }, { n: 3, form: [['Function(s)', 'All Functions'], ['Employees', 'ticked for you; untick anyone']] }, { n: 4, bar: ['+Send invites'] }],
      ['The basics.', '**Online** asks for a Google Meet or Zoom link; **Offline** asks for the room and place.', 'Choosing a function ticks its people. Only ticked employees are invited.', 'Everyone gets a notification to accept or decline.'])],
    steps: ['Press **Call a meeting**.', 'Choose Online or Offline and fill in what it asks for.', 'Pick functions or people, then **Send invites**.', 'To call it off, the organiser presses **Cancel meeting**: it leaves everyone’s calendar.'],
    ex: ['Inviting everyone but one', ['Function(s): **All Functions**.', 'Under Employees, untick Faruk, who is on leave.', 'Send. Faruk gets nothing.']],
    admin: ['The MMS does not create the online room. Make it in Google Meet or Zoom and paste the link.'],
    fix: [['The link is refused', 'Only https://meet.google.com and zoom.us links are accepted.'], ['Someone declined by mistake', 'Until the meeting starts, they can open Meetings and press **Accept**.']]
  });

  add('chat', 'Home pages', 'Chat', {
    v: 'chat', who: 'Anyone signed in',
    p: 'One-to-one and group messages between everyone on the team list. Messages arrive at once, with an unread number at the top of every page.',
    fig: [flow([['New chat', 'one person', 'p'], ['Or a group', 'two or more people and a name', 'p'], ['Write', 'Enter sends', 'a'], ['Seen', 'under your last message', 'g']])],
    steps: ['Press the **Chat** icon at the top, then **New chat**.', 'Tick one person for a private chat, or more to create a group.', 'In a group, **Members** shows who is in it. The person who runs the group renames it, adds and removes people.', 'Point at any message and press **React** to answer with an emoji. Press it again to take it back. **React** also shows who reacted.', 'In a group, type **@** and choose a name, or **@everyone**. That person gets a notice and an orange **@** on the Chat icon.'],
    ex: ['A group for one campaign', ['Nila presses **New chat**, ticks Faruk and Samira, and names the group “Dealer meet”.', 'She pastes the Drive link of the plan and presses Enter. Both see the unread number at the top of their page.', 'Tareq joins the work later, so Nila adds Tareq in **Members**.']],
    admin: ['Only the members of a chat can read it. The System Admin cannot open other people’s chats in MMS.', 'Someone switched off in Users & Roles loses chat at once. Their old messages stay in the chats they were in.', 'Files are shared as links. Nothing is uploaded into chat.', 'Each person can send 100 messages a day and 10 a minute, with 1,000 characters in one message. Code, commands, links to programs, short links and secret keys are refused. The chat stops at 150 MB, so it cannot fill the free database. The System Admin sees the storage under the message box.', 'To change these numbers, edit app.chat_rules() in supabase/chat_safety.sql and run the file again.'],
    fix: [['The Chat icon is missing', 'Run supabase/showcause_chat.sql in Supabase.'], ['Reactions do not work', 'Run supabase/chat_reactions.sql in Supabase.'], ['Mentions or limits do not work', 'Run supabase/chat_safety.sql in Supabase.'], ['“Not sent: code and commands are not allowed”', 'Write it in plain words. For a file, paste its full Google Drive link.']]
  });

  add('showcause', 'Home pages', 'Showcause', {
    v: 'showcause', who: 'Everyone receives and defends. Supervisors, Strategic Planning managers, the CBDO and the System Admin send.',
    p: 'A written request to explain something by a deadline. The person replies in MMS and the sender approves or rejects the defence.',
    fig: [flow([['Send', 'people or a whole team', 'p'], ['Notice', 'everyone sees who and why', 'a'], ['Defend', 'before the deadline', 'p'], ['Decide', 'approve or reject', 'a'], ['Undefended', 'negative mark, −5', 'a']])],
    steps: ['Press **Send a showcause**, or open a profile and press **Send showcause**.', 'Choose people or a whole team. Each person gets their own case and must reply.', 'Write the one-line reason, the details and the deadline, then send.', 'When someone replies, open **Sent by me** and press **Mark and decide**. Give the defence a mark from 1 to 5, then press **Approve** or **Reject**. A rejection needs a reason.'],
    ex: ['A late report', ['Tareq (sample supervisor) sends Nila a showcause: “Weekly report not submitted”, reply by Thursday 5 pm.', 'Nila presses **Defend now** and explains with a link.', 'Tareq approves it, so no mark stays. Had Nila not replied by Thursday, the mark would appear by itself.']],
    admin: ['The mark from 1 (very weak) to 5 (very good) is shown on the case and on the profile. It does not change the MMS score. Each member of Strategic Planning gains 5 points for an undefended showcause, after the CBDO confirms it on the Showcause page. A System Admin can also confirm, if they did not send the showcause or reject the defence. Run supabase/showcause_marks.sql once; until then the decision is saved without the mark.', 'MAYA helps the sender too: she shows each new defence with a **Mark and decide** button. Write “showcause” and a name to MAYA to send one.', 'Everyone on the team list gets a notice of each showcause. The **Showcause** icon at the top opens the full list: every name, the sender and the one-line reason. Details and replies stay private.', 'The System Admin, the CBDO and Strategic Planning members whose designation includes “Manager” can send to anyone. Other supervisors can send to people who report to them, directly or further down.', 'As System Admin you can decide or correct any showcause except your own, in **Sent by others**.', 'A negative mark takes 5 points off the MMS score of the month the showcause was sent. The KPI score does not change.', 'A late reply can still be approved, which removes the mark. **Withdraw** also removes it.'],
    fix: [['The wrong person got it', 'The sender opens **Sent by me** and withdraws it for that person or for all.'], ['A supervisor cannot find someone', 'Check that person’s supervisor in Users & Roles.']]
  });

  add('overall', 'Home pages', 'Functions Overview', {
    v: 'overall', who: 'Everyone',
    p: 'All nine marketing functions side by side: which processes each one maintains and which KPIs its daily work feeds.',
    fig: [screen('Functions Overview', [{ n: 1, table: ['Function', 'Processes maintained', 'KPIs'], rows: [['Digital', 'S1, S5', 'Leads, reach, ROMI'], ['PR', 'C4', 'Coverage, share of voice']] }],
      ['The maintenance map: one row per function.'])],
    steps: ['Find the function.', 'Read its processes, then open its workspace from the menu for the detail.'],
    ex: ['Who maintains a process?', ['Someone asks who keeps the campaign process up to date. Find the process code in the middle column and read the function’s name.']],
    admin: ['This is a reading page. Change processes in Admin Panel → Process Architecture.'],
    fix: []
  });

  add('functions', 'Function operations', 'Function workspaces', {
    v: 'fn-digital', who: 'The function’s own team; oversight, leadership and admins see all nine',
    p: 'Each marketing function has a workspace: its team, KPIs, tools, and the registers where it logs its operations.',
    fig: [screen('Digital Management', [{ n: 1, cols: [['Team', 'Samira · Team leader', 'Nila', 'Faruk'], ['KPIs', 'What the function is measured on'], ['MarTech', 'Tools it uses']] }, { n: 2, tabs: ['Digital campaign tracker (6)', 'Tracking & tag QA (3)'] }, { n: 3, table: ['Campaign', 'Brand', 'Owner', 'Status', 'Due', 'Result'], rows: [['Lead form test', 'Brand X', 'Nila', '{p:Live}', '18 Jan', '—'], ['Reach campaign', 'Brand Y', 'Faruk', '{g:Reported}', '10 Jan', 'Reach 2 lakh']] }],
      ['Who is in the team and what they are measured on.', 'The function’s registers, with the number of records in each.', 'One line per piece of work. Change the status directly in the list; overdue dates turn red.']),
      grid(['Function', 'Registers in its workspace'], [
        ['Strategic Planning & Analysis', 'Reports & dashboards, Market & competitor intelligence, Strategic initiatives, Work Register'],
        ['Brand / Portfolio', 'Brand activities & approvals, POSM & dealer engagement, Agency & vendor follow-up, plus the Brand registers'],
        ['Creative', 'Creative job tracker'], ['Motion & Cinematography', 'Video production tracker'],
        ['Digital', 'Digital campaign tracker, Tracking & tag QA'], ['OOH & Activation', 'OOH sites & requisitions, Activations & field execution'],
        ['PR & Media', 'Media relations log, plus the PR and award registers'], ['CRM, CEC & E-Commerce', 'CX cases & complaints, CRM & e-commerce operations'],
        ['Networking, Partnership & BD', 'Partner pipeline, Corporate events']])],
    steps: ['Open the function in the menu and pick the register tab.', 'Press the blue **+** button, fill in title, brand, owner, due date and status.', 'When finished, change the status and write the **Result / KPI**.'],
    ex: ['A complaint handled by CRM', ['CX cases & complaints → **+** → “Late delivery, Brand X”, owner Faruk, due 12 January.', 'On the 11th it is solved: status **Resolved**, result “Replaced within 24 hours”.']],
    admin: ['You can edit every function’s records. Employees edit what they logged; a Function Lead edits the team’s.', 'Registers hold operations. Personal daily work belongs in the Calendar.'],
    fix: [['An employee cannot edit a line', 'Someone else logged it. Their Function Lead or an admin can change it.']]
  });

  add('workreg', 'Function operations', 'Work Register (Strategic Planning)', {
    v: 'fn-sp/workregister', who: 'Strategic Planning & Analysis; those with access to its documents can read',
    p: 'A library of every piece of work the Strategic Planning team has delivered: a card with a link to the original file.',
    fig: [screen('Work Register', [{ n: 1, bar: ['Categories', 'Import', 'Export', '+Add work'] }, { n: 2, tabs: ['All work 42', 'Dashboards 12', 'Reports 18', 'Research 12'] }, { n: 3, cols: [['Dashboard', 'Sales overview, Brand X'], ['Report', 'Market study, sample'], ['Research', 'Dealer survey, sample']] }],
      ['Tools for people who may edit.', 'Filter by category.', 'Click a card to open the file.'])],
    steps: ['Press **Add work** and enter the name, category and link.', 'Leave the icon on **Automatic**: it is matched from the name.', 'Use **Categories** to rename or add groups.'],
    ex: ['Backing up the register', ['Press **Export**. A file downloads.', 'If records are lost later, **Import** brings that file back.']],
    admin: ['Check that linked files are shared with the people who need them. The register stores the link, not the file.'],
    fix: [['A card opens “You need access”', 'The file’s owner must share it in Google Drive.']]
  });

  add('brand', 'Function operations', 'Brand registers', {
    v: 'gateway', who: 'Brand Custodians for their own brands, their approver, System Admin',
    p: 'Four registers for the Brand function: the yearly brand gateway (a custodian sees only the brands that tag them or their direct reports, pastes the file links there and asks for activation; the System Admin activates), the sales demarcation, campaigns, and commissions and offers. The Marketing Led Revenue form takes its zones and campaigns from here.',
    fig: [flow([['G0 Register', 'The brand gets a record', 'n'], ['G1 Plan', 'Brand plan', 'p'], ['G2 Evidence', 'Guideline, ICP, knowledge base, audit', 'a'], ['G3 Review', 'Yearly review', 'v'], ['G4 Renew', 'Active for the year', 'g']], 'Brand Custodian Gateway: one record per brand.'),
      tree([[['Zone: North', 'p']], [['Region: N-1', 'p'], ['Region: N-2', 'p']], [['Area: N-1-A', 'n'], ['Area: N-1-B', 'n']], [['Territory', 'n'], ['Territory', 'n']]], 'Demarcation: from the brand’s highest level down. A brand that covers the whole country uses the Single Point of Demarcation.'),
      screen('Campaign Register', [{ n: 1, stats: [['Registered', '8'], ['Running today', '3', 'g']] }, { n: 2, table: ['ID', 'Name', 'Type', 'Valid', 'Demarcation and budget (BDT)'], rows: [['XX-MC-26-0001', 'Winter dealer push', 'BTL', '1 Dec – 31 Jan', 'North: 1,00,000']] }],
        ['Counts for the chosen brand.', 'The ID is created by the system. The budget is given per demarcation.'])],
    steps: ['**Add Brand** and **Add SKU:** open Brand / Portfolio Management → **Brands & SKUs**. Many brands have no SKU: the custodians, Brand Profile and gateway are on the brand itself. When you add the first SKU, it takes these over, and every further SKU gets its own.', '**Every change shows its effects first:** adding a SKU, renaming, **Move under a brand**, **Make it a brand** and **Hide** all open a review. It lists the modules that use the name and what will change. Nothing is saved until you confirm.', '**Rename:** the new name is shown everywhere, also in earlier records. **Hide** takes a brand or SKU out of the lists but keeps its history; **Show again** brings it back.', '**Brand Profile:** press the pencil on a brand. All profile fields are optional.', '**Who sees what:** Admin Panel → **Brand & SKU Access** draws it live, for every team: press a team above the chart. Click a person to open their profile, or choose one in the list above the chart to see only their brands and SKUs.', '**Gateway record:** open **Edit** and tag the Brand Custodians by profile. The list shows Brand people who are not on any brand yet.', '**Activation:** a request appears in the bell → **Gateway**. Open the file links, then press **Activate**, or **Send back** with a note. You can also set **Active** yourself without a request.', '**Someone on the wrong brand:** remove their name from that brand and save, then tag them on the right one.', '**Demarcation Register** first: add the zones, or import a CSV with region, area and territory.', '**Campaign Register:** add each campaign with its dates and budget per zone.', '**Commission / Trade Offer / Offer:** add these separately; they are not campaigns.', 'At month end the revenue form lists whatever was valid in that month.'],
    ex: ['Why is the campaign not in the revenue form?', ['The campaign was valid 1 to 31 December.', 'The report is for January, so it does not show.', 'If it really continued, extend its end date in the register.', '**A brand gets its first SKU:** Brand X adds the SKUs Red and Blue. Red takes over its custodian, gateway and files; you tag a custodian on Blue. From the open month both send a Brand report and Brand X shows the sum. If Brand X has already sent this month, that starts next month. Its earlier reports stay.']],
    admin: ['A custodian sees only the brands and SKUs that tag them. Zones, campaigns and offers belong to the brand, so the custodians of its SKUs share them. A campaign or offer can be for the whole brand or for one SKU; on a campaign for the whole brand each SKU reports only its own share of the cost.', 'Tagging a Brand Custodian also gives them that brand or SKU in Marketing Led Revenue and these registers; removing the tag takes it away. For other people use Marketing Led Revenue → **Edit coverage**.', 'Someone who works on several brands: tick **Also list people who are already on another brand**.', 'A demarcation with a budget on it, or a campaign with reported expenses, cannot be deleted. That protects past reports.'],
    fix: [['“No brand is assigned to you”', 'Tag them on their brand in the Brand Custodian Gateway, or tick the brand in Edit coverage.'], ['“No ID = no activation”', 'The older Campaign & Scheme Register expects an ID for each record. Enter it as soon as it is issued.']]
  });

  add('pr', 'Function operations', 'PR registers', {
    v: 'pipeline', who: 'PR & Media team, System Admin',
    p: 'Four registers for public relations: releases in progress, media coverage, crises, and the contacts behind them.',
    fig: [flow([['Draft', '', 'n'], ['Internal review', '', 'a'], ['Legal + sponsor', 'Both must approve', 'p'], ['Approved', '', 'v'], ['Published', 'Date filled by itself', 'g'], ['Monitored / closed', '', 'n']], 'PR Pipeline: each release is a card that moves to the right.'),
      grid(['Crisis level', 'When', 'Who speaks'], [['L1 Routine', 'A local complaint with no real reach', 'Brand or PR role'], ['L2 Elevated', 'Local media or dealers, limited spread', 'PR lead or nominated brand spokesperson'], ['L3 Severe', 'National media, regulator, safety or legal claim', 'CBDO or nominee'], ['L4 Critical', 'A threat to the whole group', 'CBDO or Board-designated spokesperson']], 'Crisis Center. Confirm the speaker in the Spokesperson Matrix tab before anyone talks to the media.')],
    steps: ['**PR Pipeline:** press **+ Release**, then move the card forward with its button.', '**Coverage & Sentiment:** log each mention with outlet, date and whether it is positive, neutral or negative.', '**Crisis Center:** press **+ Incident**, choose the level and record the time of the first response.', '**Stakeholders & Media:** keep contacts current; the releases depend on them.'],
    ex: ['Positive share', ['20 mentions this month: 14 positive, 4 neutral, 2 negative.', '14 of 20 are positive: **70%**.', 'Leaving out negative ones would raise the number and make it worthless, so log all of them.']],
    admin: ['The average crisis response on the Control Tower needs both the opening time and the first response time.'],
    fix: [['A release was moved forward by mistake', 'Open it with the pencil and set the stage back.']]
  });

  add('awards', 'Function operations', 'Awards: registry and tracker', {
    v: 'registry', who: 'PR & Media team, System Admin',
    p: 'The **Award Registry** lists awards the group could enter. The **Award Tracker** follows each entry you actually make.',
    fig: [flow([['Registry', 'Find a fitting award', 'n'], ['Legal screening', 'Pending, Cleared or Rejected', 'a'], ['Tracker', 'Create the submission', 'p'], ['Checklist', 'Six requirements', 'p'], ['Result', 'Won or lost', 'g']])],
    steps: ['Registry → **+ Award**: name, awarding body, sector and target brand.', 'Wait until Legal screening is **Cleared**.', 'Tracker → **+ Submission**, set the deadline and tick the six checklist points as they are met.', 'Record the outcome.'],
    ex: ['Win rate', ['Five entries have a result; two were won.', 'Win rate = 2 ÷ 5 = **40%**. Entries still waiting are not counted.']],
    admin: ['Rule: no entry goes out before Legal has cleared it, and no claim of an award or certificate that was not received.'],
    fix: []
  });

  add('martech', 'Handbook pages', 'MarTech Stack and Technology by Function', {
    v: 'martech', who: 'Everyone reads; Function Leads, Strategic Planning and admins edit',
    p: 'Which marketing tools the department uses, who owns each one, and how far it is adopted. **Technology by Function** shows the same list grouped by function.',
    fig: [screen('MarTech Stack', [{ n: 1, bar: ['+Category'] }, { n: 2, table: ['Category', 'Tools', 'Function(s)', 'Owner role', 'Adoption'], rows: [['Analytics', 'Sample tool A', 'Digital, SP', 'Head of Digital', '{g:Live}'], ['Email', 'Sample tool B', 'CRM', 'CRM Lead', '{a:Pilot}']] }],
      ['Adds a group of tools.', 'Edit a line to change its tools, owner or adoption status.'])],
    steps: ['Press **+ Category** or the pencil on a line.', 'Enter one tool per line, the functions using it and the owner role.', 'Set the adoption status.'],
    ex: ['A pilot ends', ['The email tool worked: change **Pilot** to **Live**. The Control Tower’s MarTech card goes up.']],
    admin: ['Never write passwords or licence keys in the notes.'],
    fix: [['A function shows “No MarTech assigned yet”', 'Edit the tool in MarTech Stack and tick that function.']]
  });

  add('gov', 'Handbook pages', 'Governance & RACI', {
    v: 'governance', who: 'Everyone reads; Strategic Planning and admins maintain',
    p: 'The department’s rulebook: who decides, who does the work, who must be asked, and who is told.',
    fig: [grid(['Letter', 'Means', 'In plain words'], [['R', 'Responsible', 'Does the work'], ['A', 'Accountable', 'Owns the result; one per step'], ['C', 'Consulted', 'Asked before'], ['I', 'Informed', 'Told after']]),
      screen('RACI Matrix', [{ n: 1, tabs: ['Marketing Policy', 'Roles & KPIs', 'Role Charter', 'RACI Matrix'], on: 3 }, { n: 2, table: ['Step', 'CBDO', 'Planner', 'Brand', 'Legal'], rows: [['Approve the brief', '{g:A}', '{p:R}', '{a:C}', '{n:I}'], ['Check the claim', '{n:I}', '·', '{p:R}', '{g:A}']] }],
        ['Four sub-tabs, from the policy to the detailed matrix.', 'Read a row to see who does what in one step. Click a role to highlight its column.'])],
    steps: ['Someone asks “may I decide this?” → **Marketing Policy**.', '“What is this role for?” → **Roles & KPIs**.', '“Who must approve this step?” → **RACI Matrix**, read the row and look for **A**.'],
    ex: ['Reading one row', ['Step “Approve the brief”: the Planner prepares it (R), the CBDO decides (A), Brand is asked first (C), Legal is told afterwards (I).']],
    admin: ['A few steps in the real matrix have no **A** yet. Strategic Planning should fill them in: a step without an owner gets forgotten.'],
    fix: [['The Document Approvals or Control Library tab is gone', 'Both are hidden on purpose since December 2026. Their data is kept.']]
  });

  add('evidence', 'Handbook pages', 'Evidence & Docs', {
    v: 'evidence', who: 'Strategic Planning, admins; others as their role allows',
    p: 'Two lists: official documents of the department, and the evidence people attached to their activities.',
    fig: [screen('Evidence & Documented Information', [{ n: 1, tabs: ['Document register', 'Submitted by employees'] }, { n: 2, table: ['Document', 'Category', 'Owner', 'Last refreshed', 'Status'], rows: [['Brand guideline, Brand X', '{p:Brand}', 'Samira', '10 Jan', '{g:Current}'], ['Price list, sample', '{p:Sales}', 'Tareq', '2 Aug', '{a:Due soon}']] }],
      ['Switch between official documents and employees’ evidence.', 'The oldest documents come first, so what needs refreshing is on top.'])],
    steps: ['Document register → **+ Document**: title, category, owner and link.', 'After updating a document, edit its line and set **Last refreshed**.', 'Submitted by employees: open links to spot-check them. Employees see only this tab, with their own files and their teammates\' files (for Brand, the people on the same brands).'],
    ex: ['Asking for missing evidence', ['Ask MAYA “activities without evidence this week”.', 'Press **Ask for evidence** beside Nila’s activity.', 'She gets it in Notifications → Evidence, adds the link, and the request closes by itself.']],
    admin: ['Evidence is a link. If the file is deleted or made private, the proof is gone. Ask people to use shared company folders.'],
    fix: [['An employee’s evidence is not listed', 'They wrote a note instead of a link, or did not save the activity.']]
  });

  add('ref', 'Handbook pages', 'Reference & Glossary', {
    v: 'reference', who: 'Everyone reads; Strategic Planning and admins edit',
    p: 'The meaning of terms, decisions reserved for senior people, data sources, and the public holidays used by the Calendar.',
    fig: [screen('Reference & Glossary', [{ n: 1, tabs: ['Reserved decisions', 'Data sources & limits', 'Glossary', 'Public holidays'], on: 3 }, { n: 2, table: ['Date', 'Day', 'Holiday'], rows: [['21 Feb', 'Sunday', 'Sample holiday'], ['26 Mar', 'Friday', 'Sample holiday']] }],
      ['Four lists.', 'The Calendar does not plan routine work on these days.'])],
    steps: ['Open **Public holidays** each December.', 'Add the coming year’s official holidays.', 'Correct dates that depend on the moon as soon as they are announced.'],
    ex: ['A holiday moves by one day', ['Edit the holiday’s date here. Daily and weekly routines in everyone’s calendar then avoid the new day.']],
    admin: ['The holiday list is the part that matters most: a missing holiday makes work look overdue for everyone.'],
    fix: []
  });

  add('bell', 'Everyday tools', 'Notifications, sign-off and task orders', {
    who: 'Everyone',
    p: 'The bell at the top collects everything that waits for a person, sorted into tabs.',
    fig: [screen('Notifications', [{ n: 1, tabs: ['KPIs', 'Meetings', 'Evidence', 'Task orders', 'Sign-off (2)', 'My reviews', 'Leave', 'Movement', 'Sent by me'], on: 4 }, { n: 2, table: ['Activity', 'State', ''], rows: [['Weekly lead report · Nila · evidence link', '{a:Waiting}', 'Approve · Revision · Reject']] }, { n: 3, bar: ['+Assign task', 'Approve all (2)'] }],
      ['**Sign-off** is what you decide. **My reviews** is what others decide about your work.', 'Open the evidence before you decide.', 'Assign task appears for supervisors, the CBDO and Strategic Planning.']),
      flow([['Assign task', 'to a person or a whole function', 'p'], ['Receive', 'goes into their calendar', 'p'], ['Done', 'with evidence', 'g'], ['Sign-off', 'approve or revise', 'a']], 'A task order. Receiving within 2 days and resubmitting within 3 days earns Responsiveness points.')],
    steps: ['Open the bell daily and clear **Sign-off** first: other people’s scores wait for it.', 'For **Revision**, write what must change. The person sees your note and resubmits.', 'Use **Reject** only when the work should not count at all.'],
    ex: ['A useful revision note', ['Weak: “Not OK”.', 'Useful: “The link opens an empty folder. Please add the photos from 12 January.”']],
    admin: ['**All approvals** (System Admin only) lists the activities, Marketing Led Revenue reports, leave and movement that wait for other supervisors. You can decide any of them except your own. The person sees that you decided on the supervisor’s behalf. KPI reports are in My KPIs → **Team approvals**, where **Approve all** approves one person’s whole report.', 'Being an admin does not by itself let you assign tasks. That needs a team, or the function Strategic Planning or Office of the CBDO.'],
    fix: [['No pop-up on the computer', 'The browser must be allowed to show notifications for the site.'], ['A sign-off goes to the wrong person', 'The **Sign-off** field of that activity names them. Edit the activity.']]
  });

  add('leave', 'Everyday tools', 'Leave and movement', {
    who: 'Every employee; supervisors approve',
    p: 'Leave means not working. Movement means working away from the office: an Official Tour or Out Station Duty.',
    fig: [grid(['', 'Leave', 'Movement'], [['Asked from', 'Your name, top right', 'Your name, top right'], ['Asks for', 'Dates; a reason is optional', 'Dates, times, location and reason'], ['Approved by', 'The supervisor', 'The supervisor'], ['On the calendar', 'Marked as leave', 'Marked as movement'], ['Counted in the scorecard', 'No', 'Yes']])],
    steps: ['Click your name at the top right.', 'Choose leave or movement, fill in the dates and send.', 'The supervisor decides in Notifications → **Leave** or **Movement**.'],
    ex: ['Two days off', ['Nila asks for leave on 14 and 15 January and Tareq approves it.', 'Her weekly report was due on the 14th. It is not counted against her.']],
    admin: ['Requests of people with no recorded supervisor come to the System Admin.', 'This does not replace the company’s HR leave record.'],
    fix: [['Work is still shown as overdue on a leave day', 'The leave is not approved yet.']]
  });

  add('maya', 'Everyday tools', 'MAYA, the assistant', {
    who: 'Everyone; more answers for admins',
    p: 'The helper at the bottom right. She finds pages, shows the day’s work, starts forms, answers questions about reports, and passes problem reports to you.',
    fig: [screen('MAYA', [{ n: 1, note: 'You: open reports' }, { n: 2, note: 'MAYA: 2 open reports' }, { n: 3, table: ['Ticket', 'Problem', ''], rows: [['Sample-001', '{r:urgent} Cannot open my KPIs', 'Reply · Take · Resolve'], ['Sample-002', '{n:low} Idea: bigger font', 'Reply · Take · Resolve']] }],
      ['Type in English or Bangla. The **বাং** button switches her replies.', 'Only System Admins see everyone’s reports.', '**Take** tells the person you are on it; **Resolve** closes it; **Reply** sends a note.'])],
    steps: ['Ask “open reports” once a week.', 'Press **Take**, fix the problem, then **Resolve**.', 'Ask “team performance” or “who needs attention” for a quick view of the team.'],
    ex: ['Questions worth trying', ['“My day”', '“Activities without evidence this week”', '“Which brands have not submitted”', '“Call a meeting”']],
    admin: ['Her answers follow the person’s role: nobody learns from MAYA what they cannot open themselves.', 'General knowledge questions are looked up on Wikipedia. Questions about people, brands or your work never leave the site.'],
    fix: [['She says she is not sure', 'Ask in fewer words, or the office network may be blocking Wikipedia.']]
  });

  add('process', 'Admin Panel', 'Process Architecture tab', {
    v: 'admin/process', who: 'System Admin',
    p: 'Two things in one tab: the animated system flow, and the register of the 11 marketing processes (C1 to C6 core, S1 to S5 capability).',
    fig: [screen('Admin Panel · Process Architecture', [{ n: 1, bar: ['+Process', '+Box', 'Reset to standard'] }, { n: 2, note: 'Live preview of the animation' }, { n: 3, table: ['#', 'Process', 'Connections', 'Actions'], rows: [['1', 'Plan the month', 'Employee → Calendar', '↑ ↓ edit delete'], ['2', 'Sign off', 'Supervisor → Sign-off', '↑ ↓ edit delete']] }, { n: 4, table: ['Box', 'Position', 'Used in'], rows: [['Calendar', 'Column 2 · Row 1', '4']] }],
      ['Add a step or a box.', 'Shows each change at once. It is what people see in System Architecture.', 'The order here is the order of the animation.', 'Boxes sit on a grid of 4 columns and 4 rows.'])],
    steps: ['Add the **Box** first, with a free column and row.', 'Add the **Process** and choose which box connects to which.', 'Move it with the arrows until the order is right.', 'Below, **+ Process** in “Marketing processes” adds one of the C or S processes with its owner, KPI and stage gate.'],
    ex: ['Adding “Budget check”', ['+ Box → “Budget check”, column 3, row 2.', '+ Process → “Check the budget”: Calendar → Budget check → Sign-off.', 'Move it above “Sign off”. Watch the preview.']],
    admin: ['**Reset to standard** throws away every change to the flow. There is no undo.'],
    fix: [['A step shows “(removed box)”', 'Its box was deleted. Edit the step and choose another one.']]
  });

  add('orgadmin', 'Admin Panel', 'Organogram tab', {
    v: 'admin/org', who: 'System Admin',
    p: 'Where the organogram is built. Changes show in People Management straight away.',
    fig: [screen('Admin Panel · Organogram', [{ n: 1, bar: ['Undo', '+Add', 'Export', 'Import'] }, { n: 2, cols: [['Unit: Creative', 'Samira · Head'], ['Under Samira', 'Nila · Designer', 'Vacant · Designer']] }, { n: 3, cols: [['Employees', 'Faruk: drag me onto a box']] }],
      ['Undo also works with Ctrl+Z.', 'Drag a box **onto** another to put it under that box, or onto its left or right **edge** to put it beside it. Its team moves with it.', 'Drag a person from this list to add them.'])],
    steps: ['Press **Export** first, so you have a copy.', 'Drag boxes, or press **+ Add** and choose **Position** (a job) or **Unit** (a team).', 'For a person who uses the MMS, choose them under “Person who is a system user”, so their box opens their profile.', 'A vacant job: leave the person empty.'],
    ex: ['Nila moves to Digital', ['Drag Nila’s box onto **Unit: Digital**.', 'In Users & Roles change her function to **Digital**: the chart does not do that for you.']],
    admin: ['A registered employee is shown from their profile (by enroll). Type a name only for someone who is not registered; if you type a registered name, it is linked to the profile for you.', 'The organogram is a picture of the structure. It does not change roles, functions or who approves whose work: set the supervisor in Users & Roles.'],
    fix: [['Dropped in the wrong place', 'Press **Undo**.'], ['The whole chart is wrong after an import', 'Import the file you exported before.']]
  });

  add('kpiresp', 'Admin Panel', 'KPI Responses tab', {
    v: 'admin/kpi', who: 'System Admin',
    p: 'Every KPI report of every employee, plus the settings that control reporting for the whole department.',
    fig: [screen('Admin Panel · KPI Responses', [{ n: 1, form: [['Evaluation year starts in', 'January'], ['Lock KPIs of months that have ended', '☑'], ['KPI reports are kept in', 'The MMS'], ['Reporting opens on day', '27']] }, { n: 2, note: '▸ Marketing-Led Revenue roles' }, { n: 3, bar: ['January', 'All functions', 'All employees', 'Pending', 'All types', 'Export CSV'] }, { n: 4, table: ['Employee', 'KPI', 'Target', 'Achievement', 'Score', 'Type'], rows: [['Nila', 'DG-S01', '200', '180', '27%', '{g:Live}'], ['Faruk', 'DG-S02', '50', '—', '—', '{a:Pending}']] }],
      ['**KPI settings.** They apply to everyone.', 'Whose revenue target is the brand’s target. The achievement comes from the Marketing Led Revenue reports.', 'Filters. **Pending** lists KPIs nobody has reported yet; pick one month to see them.', 'View, edit or delete a report. **Auto** rows come from the revenue roll-up and cannot be edited here.'])],
    steps: ['Pick the month and set the status filter to **Pending**.', 'Remind those people.', 'To correct a figure, press the pencil and save.', '**Export CSV** gives you the list for Excel.'],
    ex: ['Reading the reporting day', ['Day 27 is set. January is reported from **27 January to 26 February**.', 'With day 1 it would simply be the calendar month.']],
    admin: ['Changing “KPI reports are kept in” does **not** copy reports across. Each place shows only its own. Do not change it in the middle of a month.', 'Deleting a report removes the person’s figure for that month. Edit instead when you can.'],
    fix: [['No Pending KPIs are shown', '“All months” is selected. Choose one month.'], ['An Auto figure is wrong', 'Correct the brand’s report in Marketing Led Revenue; the KPI follows by itself.']]
  });

  add('kpiset', 'Admin Panel', 'Employee KPIs tab', {
    v: 'admin/kpiset', who: 'System Admin',
    p: 'Sets which KPIs a person has, how much each one weighs, and the target for each month.',
    fig: [screen('Admin Panel · Employee KPIs', [{ n: 1, bar: ['Faruk (900001) · no KPIs yet'] }, { n: 2, form: [['KPI code', 'DG-S02'], ['KPI name', 'Qualified leads'], ['Weight', '50%'], ['UoM', '#'], ['Better when', 'Higher (Max)']] }, { n: 3, form: [['January', '100'], ['February', '120'], ['March', '140']] }, { n: 4, bar: ['+Add KPI', 'Total weight: 100% ✓', '+Save KPIs'] }],
      ['Pick the person. The list says who has no KPIs yet.', 'One card per KPI. “Lower (Min)” is for things like cost or complaints.', 'A target for each month. For % KPIs type 10 or 10%.', 'The weights must add up to 100%.']),
      stack([['Qualified leads', 50, 'g'], ['Campaigns on time', 30, 'p'], ['Report accuracy', 20, 'v']], 'Weights of the sample person: 50 + 30 + 20 = 100.')],
    steps: ['**To change a target:** open **Targets**. Keep “Marketing Led Revenue (everyone)” or pick one employee, type over the number and press **Save changes**.', '**To set KPIs:** open **KPIs and weights**, choose the employee and check the function.', 'Press **Add KPI** for each KPI and fill in code, name, weight, unit and targets.', 'Open “Target definition…” and write what counts as evidence.', 'Check that the total weight is 100% and press **Save KPIs**.'],
    ex: ['Lower is better', ['KPI “Cost per lead”, target 100 BDT, Better when **Lower**.', 'Faruk reaches 80 BDT: 100 ÷ 80 = 125%, so he gets the full weight. Each KPI is capped at its weight.', 'At 125 BDT he would get 100 ÷ 125 = **80%** of the weight.']],
    admin: ['A revenue target saved in **Targets** changes in My KPIs, Marketing Led Revenue and the Control Tower together. Only **Brand** and **PR** have their own target. Everybody else’s is the sum of their brands and fills in by itself; a person with no brand keeps the typed target and submits their own achievement in My KPIs.', 'Example: brand A has a Brand target of 2 crore and brand B 1 crore. A designer who covers both gets 3 crore. Change brand A to 2.5 and the designer’s target becomes 3.5.', 'In Targets, **Enters** marks the person whose target is the brand’s target. A red **brand sum** means a Brand person’s target differs from the sum of their brands.', '**Brand for Marketing-Led Revenue** is only for people with a revenue KPI: brand names, **All**, or **All except …**.', 'The brands that add up are the ones in Marketing Led Revenue → **Edit coverage**.'],
    fix: [['“Total weight should add up to 100%”', 'Correct the weights before saving; otherwise the KPI score is wrong.'], ['The person sees no KPIs', 'Ask them to press Refresh in My KPIs. Also check that you saved under the right name.']]
  });

  add('time', 'Admin Panel', 'Time Tracker tab', {
    v: 'admin/tracker', who: 'System Admin only',
    p: 'How often and how long each person was signed in to the MMS, by month and by day, and how many working days that time makes.',
    fig: [flow([['Sign in', 'A session starts', 'p'], ['Working', 'A signal every 3 minutes', 'p'], ['Sign out', 'The session ends', 'g'], ['Or: no signal', 'Closed after 10 minutes. It starts again when the PC wakes up', 'a']]),
      screen('Admin Panel · Time Tracker', [{ n: 1, bar: ['January', 'Refresh', 'Export CSV'] }, { n: 2, stats: [['Active employees', '24', 'p'], ['Total time', '310h · 38.8 days', 'g'], ['PC logins', '512', 'n'], ['Average week', '3h 10m', 'v']] }, { n: 3, bars: [['Nila', 90, '18h', 'g'], ['Faruk', 15, '3h', 'a'], ['Samira', 0, '0h', 'r']] }],
        ['Month, refresh and export.', 'Totals for the people in the list.', 'Each person’s hours: green from 4 hours, amber below, red for none. Open a person for the daily view.'])],
    steps: ['Pick the month.', 'Search a name or filter by function.', 'Open a person to see their days and sessions.'],
    ex: ['From time to working days', ['Nila was signed in for 20 hours this month: 20 ÷ 8 = **2.5 working days**.', 'In the last 4 weeks she was signed in for 24 hours: 24 ÷ 4 = **6h 00m** in an average week.', 'She signed in at 9:00, refreshed the page at 9:30 and came back at 14:00. That is **2 logins**: a refresh does not count.']],
    admin: ['**Working days = time ÷ 8 hours.** The time is counted while the MMS is open and the PC is awake. Field work, calls and other software are not in it, so do not use it alone to judge anyone.', 'Tell people that sign-in time is recorded. Each person sees their own time on the Control Tower; names and times of others are only here.', 'A login is a sign-in more than 10 minutes after the last signal. Logins on a phone are shown apart.', 'The average week is the time of the last 4 weeks divided by 4, or by fewer weeks for a new person.'],
    fix: [['Someone worked but has 0 hours', 'They did not sign in, or signed in with another account.'], ['The tab shows an error, or asks for the file', 'Run **supabase/session_tracker.sql** in the Supabase SQL Editor.']]
  });

  add('health', 'Admin Panel', 'Health tab', {
    v: 'admin/health', who: 'System Admin only',
    p: 'Shows whether the database is well: speed, size, waiting approvals, access rules and the last backup. Look here **once every working day**.',
    fig: [screen('Admin Panel · Health', [{ n: 1, bar: ['+Check now'] }, { n: 2, note: '1 thing to watch · checked at 09:30' }, { n: 3, table: ['Check', 'Now', 'Result', 'What to do'], rows: [['KPI lines waiting for approval', '180', '{a:Watch}', 'SQL file 07 shows who has to approve'], ['Database size', '25 MB of 500 MB', '{g:Good}', 'Nothing'], ['Fast lists installed', 'Yes', '{g:Good}', 'Nothing'], ['Last backup', 'Today, 09:25', '{g:Good}', 'Nothing']] }],
      ['**Check now** asks the database again.', 'The short answer: everything is well, something to watch, or a problem that needs you.', 'One line for each check. Problems come first, and the last column says what to do.']),
      grid(['Check', 'Yellow', 'Red'], [['Database size', 'Above 350 MB', 'Above 450 MB'], ['A list takes, on average', 'More than 0.5 seconds', 'More than 1.5 seconds'], ['KPI lines waiting', 'More than 150', 'More than 400'], ['Last backup', 'Older than 3 days', 'Older than 7 days, or none'], ['Tables without access rules', '—', 'Any table']], 'When a line changes colour.')],
    steps: ['Open Admin Panel → **Health** and press **Check now**.', 'All green: nothing to do.', '**Watch** (yellow): read the last column and do it this week.', '**Problem** (red): do what the last column says today. “SQL file 07” means the file that starts with 07 in the project folder **safety/sql**. Run it in Supabase → **SQL Editor**, never on the Logs page.', 'Press **Check now** again to see that the line has become green.'],
    ex: ['Many approvals waiting', ['“KPI lines waiting for approval” is yellow with 180 lines.', 'You run SQL file 07. It shows that Tareq has 60 of them, so you remind Tareq.', 'Two days later the line is green.']],
    admin: ['The speed lines show about the last day, not the whole past.', 'On KPI days look twice, in the morning and in the afternoon. Most people use the MMS then.'],
    fix: [['“The health check is not installed yet”', 'Run **supabase/health_check.sql** once in the Supabase SQL Editor.'], ['“The check failed”', 'The database may be very busy. Wait a minute and press Check now again. If it fails again, open the guide book in the **safety** folder: “MMS is slow or shows timeout”.'], ['“Slow version found”', 'An older SQL file was run again. Run SQL file **08 FIX - fast lists again**.']]
  });

  add('backup', 'Admin Panel', 'Daily backup and safety kit', {
    who: 'The admin who keeps the project folder on their computer',
    p: 'The free Supabase plan makes **no backups**. You make them yourself with a double-click. The tools are in the **safety** folder of the project, not on this website.',
    fig: [flow([['Every working day', '2 Daily Backup.bat, then the Health tab', 'g'], ['Every week', '3 Test a Backup.bat', 'p'], ['Every month', 'SQL files 06, 07 and 09', 'p'], ['Before a new feature', 'Drop its SQL file on 5 Speed Test.bat', 'a']], 'The safety routine.'),
      grid(['File', 'What it does', 'Changes the live MMS'], [['1 First Time Setup', 'Saves the connection and the folder for the second copy', 'No'], ['2 Daily Backup', 'Copies all data and checks the copy', 'No'], ['3 Test a Backup', 'Opens a backup on your computer and counts every table', 'No'], ['4 Get Data Back', 'Makes a file that puts back deleted or old rows', 'Only when you run that file'], ['5 Speed Test', 'Tests speed and new SQL files on a copy', 'No'], ['6 Full Restore', 'Fills a new, empty project from a backup', 'No']]),
      grid(['Place', 'Keep backups there', 'Why'], [['MMS Backups, in your Windows user folder', 'Yes', 'The first copy. The tool puts it there'], ['A USB disk', 'Yes', 'The second copy. Keep it in a locked place'], ['Another folder on the same disk', 'No', 'If the disk breaks, both copies are lost'], ['GitHub, email or a shared folder', 'No', 'Other people could read the staff data']], 'Where backups belong.')],
    steps: ['**Once:** run **1 First Time Setup.bat** and type the database password. For the second copy give a folder on a **USB disk**.', '**Every working day:** run **2 Daily Backup.bat** and wait for the green words **BACKUP DONE**. It takes about 2 minutes. Then open the Health tab.', '**Every week:** run **3 Test a Backup.bat**. It must end with **THE BACKUP WORKS**.', '**Every month:** in the Supabase SQL Editor run SQL files **06** (size), **07** (waiting KPI lines) and **09** (access rules).', '**Before a new feature:** make a backup, then drop the new SQL file on **5 Speed Test.bat**. Use the file on the live MMS only if it ends with **PASSED**.'],
    ex: ['Somebody deleted records by mistake', ['On Tuesday, twelve brand records are missing. Monday’s backup still has them.', 'You run **2 Daily Backup.bat**, then **4 Get Data Back.bat**. You choose Monday’s backup, the table **brands** and choice **1**.', 'You run the file it made in the SQL Editor. The first time it changes nothing and shows the number of rows before and after.', 'The numbers are right, so you change the last word from **rollback** to **commit** and run it again. The records are back.']],
    admin: ['**Two copies on the same disk count as one.** If the computer breaks, both are lost. The second copy must be on another disk.', 'To change the second folder, run **1 First Time Setup.bat** again, then make a backup and check that it says “Second copy saved in” your USB disk.', 'Backups hold the data of every employee, and the files themselves have no password. Anyone who has the disk can read them.', 'The newest 30 backups are kept, and the first one of every month. In the second folder nothing is removed; clean it yourself.', 'Uploaded guide files are not in the backup.', 'The full book is **GUIDE BOOK.html** in the safety folder. It also has steps for a slow or broken site, and for a lost database.'],
    fix: [['“password authentication failed”', 'The database password was changed. Run **1 First Time Setup.bat** again. The password can be reset in Supabase → Database → Settings; nobody is signed out of the MMS.'], ['The backup cannot connect', 'The office network may block it. Try a phone hotspot. Also check that the Supabase project is not paused.'], ['“The second copy was not saved”', 'The USB disk is not plugged in, or it has another drive letter. Plug it in and run the backup again, or run the setup again.'], ['“This backup is much smaller than the last one”', 'Check first that no data is missing in the MMS. Old backups are not removed in this case.']]
  });

  add('users', 'Admin Panel', 'Users & Roles', {
    v: 'users', who: 'System Admin only',
    p: 'Who can sign in, with which email, in which function, with which role and under which supervisor. The second tab is the audit log. The **Employee ID (enroll)** is each person’s unique ID: their profile, supervisor, brands and picture are linked to it.',
    fig: [screen('Users & Roles', [{ n: 1, tabs: ['People & roles', 'Audit log'] }, { n: 2, bar: ['Search…', 'All functions', 'No email yet', '+Person'] }, { n: 3, table: ['Person', 'Company email', 'Function', 'Role', 'Supervisor', 'Start day', 'Status'], rows: [['Nila · 900002', 'nila@company', 'Digital', 'Employee', 'Samira', '1 Jan', '{g:Active}'], ['Faruk · 900001', '—', 'Digital', 'Employee', '{a:Not set}', '—', '{g:Active}']] }],
      ['The audit log shows the latest 200 changes: when, who, what.', 'The filter **No email yet** finds people who cannot sign in; **No supervisor** finds people whose approvals have nobody to go to.', 'Change a field and it is saved at once. There is no Save button.'])],
    steps: ['Find the person.', 'Change the email, function, role, supervisor, start day or Active box.', 'Wait for the confirmation, then ask them to reload the page.'],
    ex: ['Back from leave', ['Faruk first signed in on 2 January and then was away until the 14th.', 'Set his **Start day** to 15 January. Nothing before it counts as due or overdue.']],
    admin: ['**One place to change a person:** open their profile and press **Edit function, team, supervisor, brands**. It also holds their designation, role, email, revenue brands and Active. **Add Brand** and **Add SKU** there tag them as custodian straight away.', 'Click a name anywhere in the MMS to open that person’s **profile**. People add their own picture there (your name, top right → **My profile**); you can add or remove anyone’s.', '**Role Profile** and **Job Description** are optional. Fill them in **+ Person**, or later: open the profile → **Add Role Profile / Job Description**. Paste the text or a link. Each person can also add or change their own in **My profile**; only you can change someone else’s. Their team, their supervisor and Strategic Planning can read them.', '**Download profile:** press **PDF** or **Word** in a profile for a CV with the position, role profile, JD and all activities. Each person can download their own; you, management and Strategic Planning can download anyone’s, and supervisors and team members those of their team. It has no scores, targets or revenue figures.', 'The **Supervisor** approves KPI reports, leave, movement and revenue reports, and gives the monthly rating. A change applies to new requests; those already sent stay with the person who received them.', 'An email can belong to one person only, and outside addresses are refused.', 'You cannot switch off your own account.', 'Passwords: people reset their own with **Forgot password?**. You cannot see or set them.'],
    fix: [['“Another active person has the same name”', 'Two active people cannot have exactly the same name. Add a middle name or initial.'], ['“Not added”', 'The Employee ID or email already exists, or the address is not a company address.'], ['“…already reports to…”', 'Two people cannot supervise each other, directly or through others. Change the other person’s supervisor first.'], ['Who changed this?', 'Open Audit log and look for the table and time.']]
  });

  add('settings', 'Admin Panel', 'Settings', {
    v: 'settings', who: 'Opened from the Admin Panel',
    p: 'Your own account and the look of the app. Nothing here changes other people’s accounts.',
    fig: [screen('Settings', [{ n: 1, form: [['Signed in as', 'Sample Admin'], ['Role', 'System Admin'], ['Function', 'Strategic Planning']] }, { n: 2, bar: ['Light', 'Dark'] }],
      ['Your account and the sign-out button.', 'The theme, saved in this browser only.'])],
    steps: ['Choose Light or Dark.', 'If you used the MMS before sign-in existed, press **Upload my calendar from this browser** on the same computer.'],
    ex: ['Where are the KPI settings?', ['Not here: they are in Admin Panel → **KPI Responses**.', 'Revenue settings are at the bottom of **Marketing Led Revenue**.']],
    admin: ['The **?** button in the top bar replays the guided tour. Show it to new joiners.'],
    fix: []
  });

  add('help', 'Admin Panel', 'When something goes wrong', {
    who: 'System Admin',
    p: 'A quick way to find the cause before you ask for technical help.',
    fig: [flow([['One person or everyone?', '', 'p'], ['One person', 'Role, function, Active, email', 'a'], ['Everyone', 'Reload with Ctrl+F5, then check the internet', 'a'], ['Still wrong', 'Note the page, time and exact message', 'r'], ['Technical help', 'With those three facts', 'n']]),
      grid(['Message', 'Usual cause', 'What to do'], [
        ['Not available for your role', 'Access', 'Users & Roles'],
        ['Everything is slow, or “timeout”', 'The database is busy', 'Health tab, then the guide book in the safety folder'],
        ['Records are missing', 'Deleted by mistake', 'Daily backup and safety kit: Get Data Back'],
        ['…not switched on yet, run supabase/….sql', 'A database file has not been run', 'Run that file in Supabase → SQL Editor'],
        ['Could not load the sign-in library', 'Internet or office firewall', 'Try another network'],
        ['This month has ended, so its KPIs are locked', 'Month lock', 'Edit it in KPI Responses'],
        ['…was just changed by someone else', 'Two people saved at the same time', 'Make your change again; nothing was overwritten']])],
    steps: ['Ask the person which page they were on and for the exact message.', 'Look in the table above and in this chapter’s list of fixes: the search box at the top also searches messages.', 'If it is not here, collect the page, the time and the message.'],
    ex: ['A good problem report', ['“My KPIs, 28 January, 10:40. Message: No KPIs set for you yet. Employee 900001.”', 'The answer is in this manual: add KPIs in Employee KPIs.']],
    admin: ['Never send passwords, sign-in codes or keys in a problem report.'],
    fix: []
  });

  /* ---------- the book ---------- */
  const body = (c, n) => `<div class="mn-ch">
      <div class="mn-head"><small>Chapter ${n} · ${esc(c.g)}</small><h2>${esc(c.t)}</h2><p class="mn-lead">${f(c.p)}</p>
        <p class="mn-who">${icon('users', 15)}<span><b>Who:</b> ${f(c.who)}</span></p></div>
      <h3>What it looks like</h3>${c.fig.join('')}
      <h3>How to use it</h3><ol class="mn-list">${c.steps.map(s => `<li>${f(s)}</li>`).join('')}</ol>
      ${c.ex ? `<div class="mn-ex"><h3>${icon('sparkle', 16)}Example: ${f(c.ex[0])}</h3><ul>${c.ex[1].map(s => `<li>${f(s)}</li>`).join('')}</ul></div>` : ''}
      <div class="mn-ad"><h3>${icon('shield', 16)}What the admin should know</h3><ul>${c.admin.map(s => `<li>${f(s)}</li>`).join('')}</ul></div>
      ${c.fix.length ? `<h3>If something goes wrong</h3><dl class="mn-fix">${c.fix.map(x => `<div><dt>${f(x[0])}</dt><dd>${f(x[1])}</dd></div>`).join('')}</dl>` : ''}
    </div>`;
  /* everything a chapter says, for the search box */
  const plain = c => [c.t, c.g, c.p, c.who].concat(c.steps, c.ex || [], c.admin, [].concat.apply([], c.fix), c.fig.map(x => x.replace(/<[^>]*>/g, ' '))).join(' ').replace(/\*\*/g, '').toLowerCase();
  const found = () => { const w = M.q.toLowerCase().split(/\s+/).filter(Boolean); return CH.filter(c => { c.s = c.s || plain(c); return w.every(x => c.s.indexOf(x) !== -1); }); };
  function listHtml() {
    const hit = found(); let g = '';
    if (!hit.length) return '<p class="mn-none">No chapter mentions that. Try one simpler word.</p>';
    return hit.map(c => (c.g !== g ? `<h4>${esc(g = c.g)}</h4>` : '') +
      `<button type="button" data-mn-go="${c.id}"${c.id === M.cur ? ' class="on" aria-current="true"' : ''}><i>${CH.indexOf(c) + 1}</i><span>${esc(c.t)}</span></button>`).join('');
  }
  function render() {
    const i = Math.max(0, CH.findIndex(c => c.id === M.cur)), c = CH[i], prev = CH[i - 1], next = CH[i + 1];
    let g = '';
    return `<div class="card mt-16 mn">
      <div class="mn-bar0">
        <div><h3>Admin Manual</h3><p class="card-sub">${CH.length} chapters, one for each section. The people, IDs and figures in the pictures and examples are made up.</p></div>
        <button type="button" class="btn" data-mn-print>${icon('file', 15)}<span>Print or save as PDF</span></button>
      </div>
      <div class="mn-wrap">
        <nav class="mn-nav" aria-label="Chapters">
          <div class="search-box">${icon('search', 16)}<input type="text" id="mnSearch" value="${esc(M.q)}" placeholder="Search the manual…" aria-label="Search the manual" autocomplete="off"></div>
          <select class="input mn-pick" id="mnPick" aria-label="Chapter">${CH.map((x, k) => (x.g !== g ? (g ? '</optgroup>' : '') + `<optgroup label="${esc(g = x.g)}">` : '') + `<option value="${x.id}"${x === c ? ' selected' : ''}>${k + 1}. ${esc(x.t)}</option>`).join('')}</optgroup></select>
          <div class="mn-toc" id="mnToc">${listHtml()}</div>
        </nav>
        <article class="mn-main" id="mnMain" tabindex="-1">
          ${c.v ? `<a class="btn sm mn-open" href="#/${c.v}">${icon('external', 14)}<span>Open this page</span></a>` : ''}
          ${body(c, i + 1)}
          <div class="mn-foot">${prev ? `<button type="button" class="btn" data-mn-go="${prev.id}">← ${esc(prev.t)}</button>` : '<span></span>'}${next ? `<button type="button" class="btn primary" data-mn-go="${next.id}">${esc(next.t)} →</button>` : ''}</div>
        </article>
      </div></div>`;
  }
  function open(id) {
    if (!CH.some(c => c.id === id)) return;
    M.cur = id;
    try { sessionStorage.setItem('mms_manual', id); } catch (e) { /* ignore */ }
    renderView();
    const m = document.getElementById('mnMain');
    if (m) { m.focus({ preventScroll: true }); const y = m.getBoundingClientRect().top; if (y < 60 || y > innerHeight * .6) m.scrollIntoView({ block: 'start' }); }
  }
  /* a whole book on paper: a copy outside the app, removed after printing (also used by knowmms.js) */
  function printBook(title, sub, names, html) {
    let box = document.getElementById('mnPrint');
    if (box) box.remove();
    box = document.createElement('div');
    box.id = 'mnPrint'; box.className = 'mn';
    box.innerHTML = `<div class="mn-cover"><h1>${esc(title)}</h1><h2>${esc(sub)}</h2><p>The people, IDs and figures in this manual are made up.</p><ol>${names.map(t => `<li>${esc(t)}</li>`).join('')}</ol></div>` + html;
    document.body.appendChild(box);
    document.body.classList.add('mn-printing');
    const done = () => { document.body.classList.remove('mn-printing'); box.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }
  const print = () => printBook('Marketing Management System', 'Admin Manual', CH.map(c => c.t), CH.map((c, i) => body(c, i + 1)).join(''));
  document.addEventListener('click', e => {
    const go = e.target.closest('[data-mn-go]');
    if (go) { open(go.dataset.mnGo); return; }
    if (e.target.closest('[data-mn-print]')) print();
  });
  document.addEventListener('input', e => {
    if (e.target.id !== 'mnSearch') return;
    M.q = e.target.value;
    document.getElementById('mnToc').innerHTML = listHtml();
  });
  document.addEventListener('change', e => { if (e.target.id === 'mnPick') open(e.target.value); });

  const css = document.createElement('style');
  css.textContent = `
  .mn{container-type:inline-size}
  .mn-bar0{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-bottom:16px}.mn-bar0 h3{margin:0}
  .mn-wrap{display:grid;grid-template-columns:250px minmax(0,1fr);gap:28px}
  .mn-nav{position:sticky;top:76px;align-self:start;max-height:calc(100dvh - 100px);display:flex;flex-direction:column;gap:8px;min-width:0}
  .mn-nav .search-box{flex:none;min-width:0;width:100%}.mn-pick{display:none}
  .mn-toc{overflow:auto;padding-right:4px}.mn-toc h4{margin:14px 0 4px;font-size:12.5px;color:var(--text-3)}.mn-toc h4:first-child{margin-top:4px}
  .mn-toc button{display:flex;gap:8px;width:100%;text-align:left;border:0;background:none;color:var(--text);font:inherit;font-size:13.5px;line-height:1.35;padding:7px 8px;border-radius:8px;cursor:pointer}
  .mn-toc button i{font-style:normal;color:var(--text-3);min-width:18px;font-variant-numeric:tabular-nums}
  .mn-toc button:hover{background:var(--surface-2)}.mn-toc button.on{background:var(--primary-soft);color:var(--primary);font-weight:650}.mn-toc button.on i{color:inherit}
  .mn-none{font-size:13.5px;color:var(--text-2)}
  .mn-main{min-width:0;outline:0;scroll-margin-top:76px}.mn-open{float:right;margin-left:12px}
  .mn-ch{max-width:860px;font-size:14.5px;line-height:1.6}.mn-ch h2{margin:2px 0 8px;font-size:24px;line-height:1.25}.mn-ch h3{margin:26px 0 10px;font-size:16px}
  .mn-head>small{color:var(--text-3);font-size:13px}.mn-lead{margin:0 0 8px;font-size:15.5px;max-width:70ch}
  .mn-who{display:flex;gap:7px;align-items:flex-start;margin:0;color:var(--text-2);font-size:13.5px}.mn-who svg{flex:none;margin-top:3px}
  .mn-list,.mn-legend{padding-left:22px;margin:0}.mn-list li{margin:7px 0;max-width:72ch}
  .mn-fig{margin:0 0 18px}.mn-fig figcaption{margin-top:8px;font-size:13px;color:var(--text-2);max-width:72ch}
  .mn .t-g{--t:var(--success)}.mn .t-a{--t:var(--warning)}.mn .t-r{--t:var(--danger)}.mn .t-p{--t:var(--primary)}.mn .t-v{--t:var(--purple)}.mn .t-n{--t:var(--text-3)}
  .mn-flow{display:flex;align-items:stretch;gap:4px}
  .mn-step{flex:1 1 0;min-width:0;position:relative;border:1.5px solid color-mix(in srgb,var(--t) 45%,var(--border));background:color-mix(in srgb,var(--t) 8%,var(--surface));border-radius:10px;padding:12px 9px 10px;font-size:13px;line-height:1.35;display:flex;flex-direction:column;gap:3px;overflow-wrap:break-word}
  .mn-step small{color:var(--text-2);font-size:12px}.mn-no{color:var(--t);font-weight:700;font-size:12px}
  .mn-arr{flex:none;align-self:center;width:14px;height:2px;background:var(--text-3);position:relative}.mn-arr:after{content:"";position:absolute;right:0;top:-3px;width:6px;height:6px;border:solid var(--text-3);border-width:2px 2px 0 0;transform:rotate(45deg)}
  .mn-win{border:1px solid var(--border-strong,var(--border));border-radius:12px;overflow:hidden;background:var(--surface)}
  .mn-top{display:flex;align-items:center;gap:5px;padding:8px 12px;background:var(--surface-2);border-bottom:1px solid var(--border);font-size:13px}.mn-top i{width:8px;height:8px;border-radius:50%;background:var(--border-strong,var(--border))}.mn-top b{margin-left:6px}.mn-top small{margin-left:auto;color:var(--text-3);white-space:nowrap}
  .mn-body{padding:14px;display:grid;gap:13px}.mn-part{display:flex;gap:10px;align-items:flex-start}.mn-pc{flex:1;min-width:0}
  .mn-pin{flex:none;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--danger);color:var(--surface);font-size:12px;font-weight:700}
  .mn-legend{margin-top:10px;font-size:13.5px;list-style:none;padding:0;counter-reset:l;display:grid;gap:6px}
  .mn-legend li{counter-increment:l;display:block;position:relative;padding-left:30px;max-width:74ch}.mn-legend li:before{content:counter(l);position:absolute;left:0;top:1px;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--danger);color:var(--surface);font-size:11.5px;font-weight:700}
  .mn-tabs{display:flex;flex-wrap:wrap;gap:4px 14px;border-bottom:1px solid var(--border);font-size:12.5px;color:var(--text-2)}.mn-tabs span{padding:3px 0 6px}.mn-tabs .on{color:var(--primary);font-weight:650;box-shadow:0 2px 0 var(--primary)}
  .mn-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px}.mn-stats div{border:1px solid var(--border);border-radius:8px;padding:7px 10px;line-height:1.35}.mn-stats small,.mn-form small,.mn-cols small{display:block;color:var(--text-2);font-size:12px}.mn-stats b{color:var(--t);font-size:16px}
  .mn-bar{display:flex;flex-wrap:wrap;gap:7px;font-size:12.5px}.mn-bar span{border-radius:7px;padding:4px 10px;border:1px solid var(--border)}.mn-in{background:var(--surface-2)}.mn-btn{background:var(--primary);color:var(--surface);border-color:var(--primary)!important;font-weight:600}
  .mn-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;font-size:13px}.mn-form span{display:block;border:1px solid var(--border);border-radius:7px;background:var(--surface-2);padding:4px 9px;overflow-wrap:anywhere}
  .mn-scroll{overflow-x:auto}.mn-scroll table{width:100%;border-collapse:collapse;font-size:13px}.mn-scroll th,.mn-scroll td{text-align:left;padding:6px 9px;border-bottom:1px solid var(--border);vertical-align:top}.mn-scroll thead th{color:var(--text-2);font-weight:600;font-size:12.5px}
  .mn-grid{border:1px solid var(--border)}.mn-grid tbody th{white-space:nowrap}.mn-grid .y{color:var(--success);font-weight:600}.mn-grid .x{color:var(--text-3)}
  .mn-tag{display:inline-block;border-radius:999px;padding:0 8px;font-size:12px;font-weight:600;color:var(--t);background:color-mix(in srgb,var(--t) 13%,transparent)}
  .mn-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;font-size:13px}.mn-cols div{border:1px solid var(--border);border-radius:8px;padding:8px}.mn-cols span{display:block;margin-top:5px;background:var(--surface-2);border-radius:6px;padding:4px 8px}
  .mn-note{border:1px dashed var(--border-strong,var(--border));border-radius:8px;padding:8px 11px;font-size:13px;color:var(--text-2)}
  .mn-bars{display:grid;gap:7px;font-size:13px}.mn-bars div{display:grid;grid-template-columns:90px 1fr 100px;gap:10px;align-items:center}.mn-bars i{height:12px;border-radius:6px;background:var(--surface-2);overflow:hidden}.mn-bars em{display:block;height:100%;background:var(--t)}.mn-bars b{font-weight:600;font-size:12.5px}
  .mn-stack{display:flex;gap:2px;height:38px}.mn-stack span{display:grid;place-items:center;background:var(--t);color:var(--surface);min-width:0;font-size:13px}.mn-stack span:first-child{border-radius:8px 0 0 8px}.mn-stack span:last-child{border-radius:0 8px 8px 0}
  .mn-key{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px}.mn-key i{display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--t);margin-right:6px}
  .mn-tree{display:grid;justify-items:center;gap:6px;border:1px solid var(--border);border-radius:12px;padding:16px;background:var(--surface-2)}.mn-tree>div{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}.mn-tree span{border:1.5px solid color-mix(in srgb,var(--t) 50%,var(--border));background:var(--surface);border-radius:8px;padding:6px 13px;font-size:13px;font-weight:600;text-align:center}
  .mn-down{width:2px;height:15px;background:var(--text-3);position:relative}.mn-down:after{content:"";position:absolute;left:-2px;bottom:0;width:6px;height:6px;border:solid var(--text-3);border-width:0 2px 2px 0;transform:rotate(45deg)}
  .mn-ex,.mn-ad{border-radius:12px;padding:14px 18px;margin-top:22px}.mn-ex{background:var(--success-soft)}.mn-ad{background:var(--primary-soft)}
  .mn-ex h3,.mn-ad h3{margin:0 0 6px;display:flex;gap:7px;align-items:center;font-size:15px}.mn-ex h3 svg,.mn-ad h3 svg{flex:none}.mn-ex ul,.mn-ad ul{margin:0;padding-left:20px}.mn-ex li,.mn-ad li{margin:5px 0;max-width:72ch}
  .mn-fix{margin:0;display:grid;gap:10px}.mn-fix dt{font-weight:650}.mn-fix dd{margin:1px 0 0;color:var(--text-2);max-width:72ch}
  .mn-foot{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-top:28px;padding-top:16px;border-top:1px solid var(--border);max-width:860px}.mn-foot .btn{white-space:normal;max-width:100%;text-align:left}
  @container (max-width:820px){.mn-wrap{grid-template-columns:minmax(0,1fr);gap:16px}.mn-nav{position:static;max-height:none}.mn-pick{display:block;width:100%}
    .mn-toc{display:none;max-height:260px}.mn-nav:has(input:not(:placeholder-shown)) .mn-toc{display:block;border:1px solid var(--border);border-radius:10px;padding:6px}.mn-main{overflow-wrap:break-word}}
  @container (max-width:640px){.mn-flow{flex-direction:column}.mn-arr{width:2px;height:13px}.mn-arr:after{right:-2px;top:auto;bottom:0;transform:rotate(135deg)}.mn-step{flex:none}.mn-open{float:none;margin:0 0 10px}.mn-body{padding:10px}.mn-bars div{grid-template-columns:70px 1fr 88px}}
  #mnPrint{display:none}
  @media print{body.mn-printing>*:not(#mnPrint){display:none!important}
    body.mn-printing #mnPrint{display:block;--bg:#fff;--surface:#fff;--surface-2:#f7f9fc;--border:#d5dce6;--border-strong:#b6c1cf;--text:#0f172a;--text-2:#475569;--text-3:#5b6b82;--primary:#1d4ed8;--success:#15803d;--warning:#b45309;--danger:#b91c1c;--purple:#6d28d9;--primary-soft:#eef3ff;--success-soft:#ecf8f0;color:#0f172a;background:#fff}
    body.mn-printing{background:#fff!important}
    #mnPrint *{-webkit-print-color-adjust:exact;print-color-adjust:exact}#mnPrint .mn-ch{break-before:page;max-width:none;font-size:11pt}#mnPrint .mn-fig,#mnPrint .mn-ex,#mnPrint .mn-ad,#mnPrint .mn-fix div{break-inside:avoid}#mnPrint h3{break-after:avoid}#mnPrint .mn-cover ol{columns:2}}
  `;
  document.head.appendChild(css);
  Object.assign(M, { render, open, chapters: CH, kit: { flow, screen, stack, grid, tree, f, printBook } });
})();
