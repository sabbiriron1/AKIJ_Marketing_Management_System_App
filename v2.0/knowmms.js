/* =========================================================================
   Know Your MMS: the user manual in System Architecture → Know Your MMS.
   Loaded after manual.js, whose drawing kit it uses.

   One manual per kind of user. It is put together for the person signed in,
   from their function, role and team, so nobody reads another function's
   manual. The pages listed come from the live menu (navGroups / navVisible)
   and the registers from FN_REGISTERS, so they follow the system.
   Only the System Admin can look at another team's manual (to check it).

   This file is public (the site serves it), so every name, ID and figure in
   it is made up. Never put real people, targets or results in an example.
   ** ** makes text bold.
   ========================================================================= */
(function () {
  'use strict';
  if (window.KNOWMMS || !window.MANUAL || !MANUAL.kit || typeof ARCH_TABS === 'undefined') return;
  const { flow, screen, stack, grid, tree, f, printBook } = MANUAL.kit;
  const KM = window.KNOWMMS = { cur: 'glance', q: '', as: '', sup: false };
  try { KM.cur = sessionStorage.getItem('mms_know') || 'glance'; } catch (e) { /* ignore */ }

  /* ---------- who is reading ---------- */
  const TITLE = { sp: 'Strategic Planning & Analysis', brand: 'Brand Custodian', creative: 'Creative team', motion: 'Motion & Cinematography team', digital: 'Digital team',
    ooh: 'OOH & Activation team', pr: 'PR & Media team', crm: 'CRM, CEC & E-Commerce team', bd: 'Networking, Partnership & BD team', cbdo: 'Office of the CBDO' };
  function reader() {
    const me = cloud.me || {}, preview = isAdmin() && KM.as;
    const c = preview ? { k: KM.as, role: KM.as === 'cbdo' ? 'leadership' : 'employee', boss: KM.sup || KM.as === 'cbdo', preview: true }
      : { k: me.function_key || '', role: me.role || 'employee', boss: mySubordinates().length > 0, preview: false };
    c.admin = c.role === 'admin'; c.lead = c.role === 'lead';
    c.all = ['oversight', 'leadership', 'admin'].indexOf(c.role) !== -1;
    c.assign = c.boss || c.k === 'sp' || c.k === 'cbdo';
    c.reports = c.k === 'brand' || c.k === 'pr';
    c.title = TITLE[c.k] || (FN_KEYS[c.k] || 'Marketing team');
    return c;
  }
  /* run something with the reader's own rights, so a preview shows that team's menu */
  function asReader(c, fn) {
    if (!c.preview) return fn();
    const me = cloud.me;
    cloud.me = Object.assign({}, me, { function_key: c.k, role: c.role });
    try { return fn(); } finally { cloud.me = me; }
  }
  /* the menu of the reader: [group, [[view, label]]] */
  function menuOf(c) {
    return asReader(c, () => navGroups().filter(Boolean).map(g => {
      if (!g.functions) return [g.section, (g.items || []).filter(i => navVisible(i.view)).map(i => [i.view, i.label])];
      const list = [];
      Object.keys(FN_KEYS).filter(k => navVisible('fn-' + k)).forEach(k => {
        list.push(['fn-' + k, FN_KEYS[k]]);
        if (k === c.k || !c.all) (FN_SECTIONS[k] || []).filter(s => navVisible(s[0])).forEach(s => list.push([s[0], s[1]]));
      });
      return [c.all ? 'Function Operations' : 'Your team', list];
    }).filter(g => g[1].length));
  }

  /* ---------- what each team does in its own workspace ---------- */
  const TEAM = {
    sp: { p: 'Your team logs its reports, market insight and strategic initiatives here, and keeps every finished piece of work in the Work Register.',
      day: 'Log each report, insight or initiative in your workspace and move its status.', week: 'Add finished work to the **Work Register** with its link.',
      ex: ['A monthly sales report', ['**Reports & dashboards** → **Report**: “Monthly sales report, Brand X”, cadence Monthly, audience CBDO, due 10 January.', 'When it is sent, set the status to **Delivered** and write the result.', 'Add it to the **Work Register**, so the team can find it next year.']],
      ask: ['“Which brands have not submitted”', '“Team performance”', '“Brand team progress today”', '“Add a policy”'] },
    brand: { p: 'Your team logs its brand activities, POSM and dealer work, and agency follow-ups here. The five brand pages under it each have their own chapter.',
      day: 'Log brand activities, POSM and vendor follow-ups in your workspace and move their status.', week: 'Register every new campaign and offer **before** it starts.',
      ex: ['Dealer signboards for Brand X', ['**POSM & dealer engagement** → **POSM / dealer item**: “Dealer signboards”, area Bogura, quantity 40, status **Requested**.', 'Move it to **In production**, then **Deployed**.', 'When all are up, set **Completed** and write the result: “40 of 40 installed”.']],
      ask: ['“ROMI of brand A”', '“Fill my report from this” (with your sales sheet attached)', '“Why did ROMI drop”', '“Is there a holiday this month”'] },
    creative: { p: 'Every design request lives here as one job, from the brief to the delivered file.',
      day: 'Move each job to its real status, and count the revision rounds.', week: 'Look for jobs waiting in **In review** and follow them up.',
      ex: ['A leaflet for Brand X', ['**Creative job**: “Dealer leaflet”, deliverable Brochure / leaflet, requested by Faruk (Brand), due 18 January, status **Brief received**.', 'After the review comes back, set **Revisions** and write 1 under **Revision rounds**.', 'On delivery set **Delivered** and answer **Approved first pass?** with No.']],
      ask: ['“What is due this week”', '“Mark dealer leaflet done”', '“Find activities about packaging”', '“My work without evidence”'] },
    motion: { p: 'Every video lives here as one production, from planning to the delivered file.',
      day: 'Move each production to its real stage: shooting, editing or review.', week: 'Check the shoot dates of the coming week.',
      ex: ['A product video for Brand X', ['**Production**: “Product video”, format Product video, length 45 seconds, shoot date 12 January, status **Pre-production**.', 'On the day set **Shooting**, then **Editing**, then **Review**.', 'On delivery set **Delivered** and write the result.', 'If you travel for the shoot, also ask for **Movement**.']],
      ask: ['“Out station Gazipur tomorrow”', '“Plan my day”', '“Move the edit review to next Monday”', '“What did I do last week?”'] },
    digital: { p: 'Every digital campaign is logged here, and every site or page whose tracking you check.',
      day: 'Update the status of live campaigns.', week: 'Check that every live campaign has its **UTM / pixel in place**.',
      ex: ['A lead campaign on Meta', ['**Digital campaign**: “Lead form test, Brand X”, platform Meta, objective Leads, UTM / pixel in place **Yes**, status **Live**.', 'When it ends set **Completed**.', 'After the report is sent set **Reported** and write the result: “180 leads”.']],
      ask: ['“What does UTM mean?”', '“Average cost per lead by brand” (with your sheet attached)', '“My busiest day”', '“Tasks without evidence”'] },
    ooh: { p: 'Every billboard, sign and shop branding is logged here, and every activation in the field.',
      day: 'Move each site and activation to its real status.', week: 'Check which sites are approved but not yet installed, and which are done but not billed.',
      ex: ['A billboard and a dealer roadshow', ['**OOH site**: location Cumilla highway, media type Billboard, vendor name, status **Requisition**. Then **Approved**, **Installed / live**, **Completed**, **Billed**.', '**Activation**: “Dealer roadshow”, location Khulna, status **Planned**.', 'After the day, write the **Reach / contacts** and set **Completed**.', 'For the field visit, also ask for **Movement**.']],
      ask: ['“Official tour to Khulna on Monday 9am to 6pm”', '“My day”', '“Add site visit on Sunday for 3 hours”', '“My overdue work”'] },
    pr: { p: 'Your team logs its contact with the media here. The PR and award pages under it each have their own chapter.',
      day: 'Log each query, interview, briefing or placement in the **Media relations log**, and move releases forward.', week: 'Log all coverage of the week: positive, neutral and negative.',
      ex: ['A query from a newspaper', ['**Media interaction**: outlet Sample Daily, type Query, status **Open**.', 'When you send the answer, set **In progress**.', 'After it is printed, set **Closed** and log the story in **Coverage & Sentiment**.']],
      ask: ['“Level 2 crisis”', '“Reserved decisions”', '“Find activities about press release”', '“Who is in Brand”'] },
    crm: { p: 'Customer cases and complaints are logged here, and the daily CRM and e-commerce operations.',
      day: 'Log each case and move it until it is **Resolved** and **Closed**.', week: 'Look for cases that are still **Open** after their due date.',
      ex: ['A late delivery', ['**Case**: “Late delivery, Brand X”, channel Call center, your ticket number, due 12 January.', 'When it is solved, set **Resolved** and write “Replaced within 24 hours”.', 'Never write a customer’s name, phone or address: the ticket number is enough.']],
      ask: ['“Overdue”', '“Mark the call report done”', '“What is a CDP?”', '“My performance”'] },
    bd: { p: 'Partners are followed here from first contact to active, together with the corporate events.',
      day: 'Move each partner to its real stage after every contact.', week: 'Look for proposals that were sent and not answered.',
      ex: ['A new bank partner', ['**Partner**: “Sample Bank”, partner type Bank, status **Prospect**.', 'Move it: **Contacted**, **Proposal sent**, **MoU signed**, **Active**.', '**Event**: “Partner evening”, venue, status **Planning**, then **Confirmed**, **Held** and **Reported**.']],
      ask: ['“Call a meeting with Brand tomorrow at 3pm”', '“My meetings”', '“Who is in Creative”', '“Is 16 December a holiday?”'] }
  };
  /* the reader's registers, drawn from the live list */
  function workspace(c) {
    const t = TEAM[c.k], regs = (FN_REGISTERS[c.k] || []), r = regs[0];
    if (!t || !r) return null;
    return { v: 'fn-' + c.k, p: t.p,
      fig: [screen(FN_KEYS[c.k], [{ n: 1, tabs: regs.map(x => x.label) }, { n: 2, bar: ['+' + r.one] }, { n: 3, form: [['Title', 'What the work is'], ['Brand, owner, due date', 'Who and when']].concat((r.fields || []).map(x => [x.label.replace(/\?$/, ''), 'Fill in'])) }],
          [regs.length > 1 ? 'Your registers. Open the one that fits the work.' : 'Your register.', 'The blue button adds a new line.', 'What you fill in for “' + r.label + '”. Add the **Status** and, when finished, the **Result / KPI**.']),
        ...regs.map(x => flow(x.statuses.map((s, i) => [s, '', i === x.statuses.length - 1 ? 'g' : i ? 'p' : 'n']), '**' + x.label + '**: the status moves from left to right.'))],
      steps: ['Open **' + FN_KEYS[c.k] + '** in the menu and choose the register.', 'Press the blue button, fill in the title, brand, owner and due date, and save.', 'Change the status in the list as the work moves. Overdue dates turn red.', 'When it is finished, write the **Result / KPI**.'],
      ex: t.ex,
      know: ['The register shows the team’s operations. Your own daily work also belongs in the **Calendar**: the scores are worked out from there.', c.lead ? 'As Function Lead you can change every line of your team.' : 'You can change the lines you logged. Your Function Lead or a System Admin can change the others.'],
      fix: [['You cannot change a line', 'Someone else logged it. Ask them or your Function Lead.']] };
  }

  /* ---------- the chapters: g group, id, t title, when(reader), make(reader) ---------- */
  const CH = [];
  const add = (g, id, t, when, make) => CH.push({ g, id, t, when, make });
  const any = () => true, BR = c => c.k === 'brand', PR = c => c.k === 'pr', SP = c => c.k === 'sp';

  add('Start here', 'glance', 'Your MMS at a glance', any, c => ({ glance: true }));

  add('Start here', 'screen', 'Find your way around', any, c => ({
    p: 'The same frame is around every page: the menu on the left, the bar at the top, and MAYA at the bottom right.',
    fig: [grid(['Where', 'What it does'], [['Menu, left', 'Your pages. You see only what your role can open.'], ['Search employee, top', c.all || c.k === 'sp' ? 'Opens a person’s calendar.' : 'Opens a team member’s calendar, to read.'], ['Bell, top right', 'Everything that waits for you.'], ['Your name, top right', 'Leave, movement, your profile and sign out.'], ['? button', 'Plays the guided tour again.'], ['Moon / sun', 'Dark or light screen.'], ['MAYA, bottom right', 'Ask her anything about the MMS or your work.']])],
    steps: ['Sign in with **Continue with Google** and your company account. Or use your company email and password.', 'The first page is the **Control Tower**.', 'Open a page from the menu. The arrow beside a group opens or closes it.'],
    know: ['Your work is saved to the cloud. The top bar says when it was last saved.', 'Always sign out on a shared computer.'],
    fix: [['You forgot your password', 'On the sign-in page press **Forgot password?** or **Email me a one-time code instead**.'], ['A page you heard of is not in your menu', 'It is not open to your role. This manual leaves those pages out.']]
  }));

  add('Start here', 'install', 'Install it on your PC or phone', any, c => ({
    p: 'You can use the MMS like an app: with its own AR icon and its own window. It is the same MMS, with the same sign-in and the same work.',
    fig: [grid(['Your device', 'How to install'], [['PC: Chrome or Edge', 'Your name, top right → **Install app** → **Install**'], ['Android phone', 'Open the MMS in Chrome → your name → **Install app** → **Install**'], ['iPhone or iPad', 'The **Share** button → **Add to Home Screen** → **Add**']])],
    steps: ['Open the MMS in your browser and press your name at the top right.', 'Press **Install app** and follow what it says.', 'From now on open the MMS with the **AR** icon.'],
    know: ['You always get the newest version. There is nothing to update.', 'The app needs the internet, just like the website.', 'Signing in with an emailed code? Type the 6-digit code in the app. The link in the email opens the browser.'],
    fix: [['The app looks old or stuck', 'Press your name → **Reload the app**.'], ['There is no install question', 'The app is already installed, or your browser cannot install it. Use Chrome or Edge on a PC.']]
  }));

  add('Your daily work', 'tower', 'Control Tower', any, c => ({
    v: 'dashboard', p: 'Your home page. It shows what is new for you, your scores, your KPIs and what is still to do today.',
    fig: [screen('My work', [{ n: 1, note: 'Good morning, Nila Rahman' }, { n: 2, bar: ['+Update my work (3)', 'Add activity'] }, { n: 3, stats: [['Effectiveness', '34 / 50', 'g'], ['Efficiency', '40 / 50', 'g'], ['Marketing Led Revenue', '62%', 'a']] }, { n: 4, cols: [['Dealer visits', '3 done · 1 planned · 5 needed'], ['Visit 5 dealers', 'Today · Update']] }],
      ['Your name and the brands and SKUs you have access to.', '**Update my work** opens each activity of today and every late one, one after another.', 'Your scores of this month.', 'How many activities each KPI needs this month. Lower on the page, **Average weekly time** and **Working days this month** show how long you were signed in to the MMS. 8 hours are 1 working day.' + (c.boss || c.all ? ' You also have the **Team & department** tab.' : '')]),
      screen('Update activity (the pop-up)', [{ n: 1, form: [['Status', 'Done'], ['Hours spent', '2'], ['KPI this supports', 'Dealer visits'], ['Task objective', 'Revenue']] }, { n: 2, form: [['What was done', 'Visited 5 dealers, 2 new orders'], ['Evidence link', 'https://drive…']] }],
      ['Where the work stands and which KPI it supports.', 'Needed when the status is Done.'])],
    steps: ['Answer **New for you** first: tasks, meetings and requests for evidence.', 'Press **Update my work**.', 'Fill in the pop-up and press **Save and next** until the list is empty.', 'If a KPI needs more activities, press **Add activity** beside it.'],
    fix: [['An activity says “Choose the KPI”', 'Press **Update** and choose it. For work that belongs to no KPI choose **Other work**.']]
  }));

  add('Your daily work', 'tasks', 'My Tasks', any, c => ({
    v: 'tasks', p: 'Your job description as a list of tasks. The Calendar takes its activities from this list.',
    fig: [screen('My Tasks', [{ n: 1, bar: ['+Task'] }, { n: 2, table: ['✦ Innovative work', 'Frequency', 'Hours'], rows: [['Test a new idea', 'One-time', '6']] }, { n: 3, table: ['Repetitive work', 'Frequency', 'Hours'], rows: [['Weekly report', 'Weekly', '2']] }],
      ['Adds a task.', 'New ideas and improvements. Full Innovation marks need 30% or more of your done hours here.', 'Routine work.'])],
    steps: ['Press **+ Task** and describe it in one line.', 'Choose Innovative or Repetitive, how often, and the hours.', 'Go to the **Calendar** and plan it on a date.'],
    fix: [['A task is not in the Calendar’s list', 'Add it here first.']]
  }));

  add('Your daily work', 'calendar', 'Calendar and evidence', any, c => ({
    v: 'calendar', p: 'You plan each activity here, mark it done here, and add the proof. Your scores are worked out from this page.',
    fig: [screen('Add calendar activity', [{ n: 1, form: [['Task', 'Weekly report'], ['Date', '15 January'], ['Frequency', 'Weekly'], ['Hours', '2']] }, { n: 2, form: [['Task objective', 'Revenue'], ['Task category', 'Repetitive'], ['KPI it supports', 'Choose your KPI']] }, { n: 3, form: [['Evidence link', 'https://drive…']] }, { n: 4, form: [['Sign-off', 'Your supervisor'], ['Status', 'Done']] }],
      ['What, when and how long.', 'Why it matters. Work with no objective counts only half.', 'Proof: a link that opens for your supervisor.', 'Who approves it, and where it stands.']),
      flow([['Mark Done', 'with an evidence link', 'p'], ['Sign-off', 'your supervisor is notified', 'a'], ['Decision', 'Approve, Revision or Reject', 'a'], ['Score', 'updated', 'g']])],
    steps: ['Press **+ Activity**, choose the task and fill in the four parts.', 'On the day, set the status to **Done**, write what was done and paste the evidence link.', 'If it comes back for revision, correct it and press **Resubmit** in the bell → **My reviews**.'],
    know: ['**Mark it Done on the same day.** “Finished” means the day someone marks the activity **Done** in the MMS. Work finished on time but marked the next day counts as late, so update on the same day.', 'Each activity has its own ID, such as 900001-K7Q2XM. Press **Find by ID** to open one.', 'Put the file in a shared company folder and share it with your supervisor before you paste the link.', 'Tick **No evidence needed** only when there is nothing to link.'],
    fix: [['Done, but not counted as on time', 'It was marked Done after its date. The MMS counts the day you mark it, not the day you did it. From January 2027 such work gives no points.'], ['The link does not count', 'It must begin with http or https.']]
  }));

  add('Your daily work', 'meetings', 'Meetings', any, c => ({
    v: 'meetings', p: 'Call a meeting, or answer an invitation. It goes into everyone’s calendar and counts as Innovative work.',
    fig: [screen('Call a meeting', [{ n: 1, form: [['Title', 'Monthly review'], ['Date', '20 January'], ['Start', '11:00'], ['Duration', '1 hour']] }, { n: 2, form: [['Online or offline', 'Offline'], ['Meeting room', 'Conference Room 2'], ['Place', 'Head office']] }, { n: 3, form: [['Function(s)', 'All Functions'], ['Employees', 'ticked for you']] }, { n: 4, bar: ['+Send invites'] }],
      ['The basics.', '**Online** asks for a Google Meet or Zoom link. **Offline** asks for the room and place.', 'Choosing a function ticks its people. Untick anyone who is not needed.', 'Each person can accept or decline.'])],
    steps: ['Invited? Press the **Meetings** icon at the top and press **Accept** or **Decline**.', 'To call one, open **Meetings** → **Call a meeting**, fill it in and press **Send invites**.', 'To call it off, open it and press **Cancel meeting**.'],
    fix: [['The link is refused', 'Only Google Meet and Zoom links are accepted. Create the meeting there first.']]
  }));

  add('Your daily work', 'chat', 'Chat', any, c => ({
    v: 'chat', p: 'Write to anyone in MMS, one to one or in a group. Only the people in a chat can read it.',
    fig: [flow([['New chat', 'choose one person', 'p'], ['Or a group', 'choose two or more, give a name', 'p'], ['Write', 'press Enter to send', 'a'], ['Seen', 'shows under your message', 'g']])],
    steps: ['Press the **Chat** icon at the top, or open **Chat** in the menu.', 'Press **New chat**. Tick one person, or two or more to make a group.', 'Write and press **Enter**. **Shift + Enter** starts a new line.', 'Point at a message to **Reply**. You can also **Edit** or **Delete** your own.', 'Press **React** under any message to answer with an emoji. Press the same emoji again to take it back.', 'In a group, type **@** and choose a name, or **@everyone**. They get a notice, and an orange **@** shows on their Chat icon.', 'You can send 100 messages a day, each up to 1,000 characters. Code, commands, short links and links to programs are not sent.'],
    know: ['The number on the Chat icon is your unread messages.', 'To share a file, paste its Google Drive link.', 'Whoever makes a group runs it: they rename it, add and remove people. Anyone can leave.'],
    fix: [['No pop-up for a new message', 'Open the bell and turn on desktop notifications.']]
  }));

  add('Your daily work', 'showcause', 'Showcause: how to defend yourself', any, c => ({
    v: 'showcause', p: 'A showcause asks you to explain something by a deadline, such as late or unauthorised work. You must reply in MMS.',
    fig: [flow([['Showcause', 'red bar, bell and MAYA tell you', 'a'], ['Defend', 'write your reply before the deadline', 'p'], ['Decision', 'the sender approves or rejects', 'a'], ['Approved', 'no negative mark', 'g']])],
    steps: ['Press **Defend now** in the red bar, or open **Showcause** → **For me**.', 'Explain what happened and paste links to your proof. Press **Send my defence**.', 'The sender gives it a mark from 1 to 5 and approves or rejects it. The Showcause icon tells you the result.'].concat(c.boss || c.admin ? ['To send one: open **Showcause** → **Send a showcause**, choose people or a whole team, write the reason and set the deadline.', 'When they reply, open **Sent by me** press **Mark and decide**, give a mark from 1 to 5, then **Approve** or **Reject**. MAYA also shows you each new defence; write “showcause” to her to send one.'] : []),
    know: ['Everyone in MMS gets a notice of each showcause: the **Showcause** icon at the top shows the full list of names and the one-line reason. The details, your defence and the decision are seen only by you, the sender, the people above you, Strategic Planning, the CBDO and the System Admin.', 'No reply in time, or a rejected defence, is a **negative mark** on your profile. It takes **5 points** off your MMS score of the month the showcause was sent, and Strategic Planning can gain them. If the defence is accepted later, your points come back. Your KPI score does not change.'],
    fix: [['The deadline has passed', 'Reply anyway. If the sender approves it, the negative mark goes away.'], ['I made a mistake in my defence', 'Press **Correct my defence** before the sender decides.']]
  }));

  add('Your daily work', 'bell', 'The bell: what waits for you', any, c => ({
    p: 'Open it every day. Each tab is one kind of thing.',
    fig: [grid(['Tab', 'What you do there'], [['Showcause', 'Defend yourself, and see all notices'], ['MAYA', 'Your morning brief and reminders'], ['KPIs', 'See decisions on your KPIs'], ['Meetings', 'Accept or decline'], ['Evidence', 'Add proof someone asked for'], ['Task orders', 'Press **Receive** to put an assigned task in your calendar']]
      .concat(BR(c) ? [['Gateway', 'See if your brand was activated or sent back']] : [], c.boss || c.admin ? [['Sign-off', 'Approve your team’s work']] : [], [['My reviews', 'What your supervisor decided. **Resubmit** after a revision'], ['Leave and Movement', c.boss || c.admin ? 'Decide requests of your team' : 'See if yours was approved']], c.assign ? [['Sent by me', 'Follow the tasks you assigned']] : [], c.admin ? [['All approvals', 'Decide for other supervisors']] : [])),
      flow([['Receive', 'within 2 days', 'p'], ['Do it', 'it is in your calendar', 'p'], ['Done', 'with evidence', 'g'], ['Sign-off', 'by the person who asked', 'a']], 'A task someone assigned to you. Receiving it within 2 days, and resubmitting within 3 days after a revision, earns Responsiveness points.')],
    steps: ['Open the bell and look at the tabs with a number.', '**Task orders** first: press **Receive**.', 'Then **My reviews**: correct what came back and press **Resubmit**.'],
    fix: [['No pop-up on your computer', 'Allow notifications for this site in your browser.']]
  }));

  add('Your daily work', 'leave', 'Leave and movement', any, c => ({
    p: 'Leave means you are not working. Movement means you work outside the office: an Official Tour or Out Station Duty.',
    fig: [grid(['', 'Leave', 'Movement'], [['Where', 'Your name → **On leave today**', 'Your name → **Movement**'], ['You fill in', 'Dates; a reason is optional', 'Dates, times, location and reason'], ['Who approves', 'Your supervisor', 'Your supervisor'], ['Counted in your score', 'No', 'Yes, it is working time']])],
    steps: ['Click your name at the top right.', 'Choose leave or movement, fill it in and send.', 'The bell tells you the decision. Until then you can cancel it in the same place.'],
    know: ['This does not replace the company’s HR leave record.', 'Or tell MAYA: “leave on 5 and 6 January”.'],
    fix: [['Work shows as overdue on a leave day', 'The leave is not approved yet.']]
  }));

  /* ---- Brand ---- */
  add('Your brand', 'b-flow', 'How the brand pages fit together', BR, c => ({
    p: 'Your brand pages build on each other. When you fill them in this order, the monthly revenue form is almost ready by itself.',
    fig: [flow([['Gateway', 'Files of your brand', 'n'], ['Demarcation', 'Your sales zones', 'p'], ['Campaigns', 'Dates and budget by zone', 'p'], ['Offers', 'Commissions and trade offers', 'p'], ['Marketing Led Revenue', 'By the 28th', 'v'], ['KPI', 'Fills in by itself', 'g']], 'From left to right. The first two are done once; campaigns and offers whenever there is a new one.')],
    steps: ['Once: add your gateway files and your demarcation.', 'Before every campaign or offer starts: register it.', 'On the 27th or 28th: send your Marketing Led Revenue.'],
    know: ['You see only the brands you, or people who report to you, are tagged on.'],
    fix: [['“No brand is linked to you yet”', 'Ask the System Admin to tag you on your brand.']]
  }));
  add('Your brand', 'b-brands', 'Brands & SKUs', BR, c => ({
    v: 'brands', p: 'The profile of each of your brands: its custodians, gateway status and Brand Profile. Some brands have SKUs; then each SKU has its own.',
    fig: [screen('Brands & SKUs', [{ n: 1, cols: [['Brand X', 'Gateway: Active', 'Custodian: Nila']] }, { n: 2, table: ['Brand Profile', ''], rows: [['Tagline', 'Sample tagline'], ['Target customers', 'Home builders']] }],
      ['Who is responsible for the brand, and whether its gateway is active.', 'Facts about the brand. The System Admin fills them in.'])],
    steps: ['Open the page and check that your brands and custodians are right.', 'If something is wrong or missing, tell the System Admin.'], fix: []
  }));
  add('Your brand', 'b-gate', 'Brand Custodian Gateway', BR, c => ({
    v: 'gateway', p: 'Each brand needs an active gateway for the year. You add the file links and ask; the System Admin checks them and activates.',
    fig: [flow([['Add file links', 'four files', 'p'], ['Ask for activation', 'you press it', 'p'], ['Check', 'by the System Admin', 'a'], ['Active', 'for the year', 'g']]),
      grid(['File', 'What it is'], [['Guide', 'The brand guideline'], ['ICP', 'Who the ideal customer is'], ['KB', 'The knowledge base of the brand'], ['Audit', 'The brand audit']])],
    steps: ['Open the page and press **Add file links** on your brand.', 'Paste the link of each file and save.', 'Press **Ask for activation**.', 'Watch the bell → **Gateway** for the answer.'],
    know: ['Share the files with the System Admin first, or the links will not open.'],
    fix: [['It was sent back', 'Read the note, correct the file or link and ask again.']]
  }));
  add('Your brand', 'b-dem', 'Demarcation Register', BR, c => ({
    v: 'demarc', p: 'Your sales areas, from the highest level down. Revenue is reported and campaigns are budgeted by these zones.',
    fig: [tree([[['Zone: North', 'p']], [['Region: N-1', 'p'], ['Region: N-2', 'p']], [['Area: N-1-A', 'n'], ['Area: N-1-B', 'n']], [['Territory', 'n'], ['Territory', 'n']]], 'Start from the highest level your brand uses. You do not need all four.')],
    steps: ['Choose your brand.', 'Press **Add demarcation** for each zone. For a long list, use **CSV template** and then **Import CSV**.', 'Does the brand cover the whole country as one? Press **Single Point of Demarcation** instead.'],
    know: ['IDs are created by the system.', 'A zone that has a budget on it cannot be deleted. That protects past reports.'],
    fix: [['The revenue form says to set up the register first', 'This brand has no zone yet. Add one here.']]
  }));
  add('Your brand', 'b-camp', 'Campaign Register', BR, c => ({
    v: 'campaigns', p: 'Every campaign and activity of your brand, with its dates and its budget in each zone.',
    fig: [screen('Campaign Register', [{ n: 1, stats: [['Registered', '8'], ['Running today', '3', 'g']] }, { n: 2, table: ['ID', 'Name', 'Type', 'Valid', 'Budget by demarcation (BDT)'], rows: [['XX-MC-26-0001', 'Winter dealer push', 'BTL', '1 Dec – 31 Jan', 'North: 1,00,000']] }],
      ['Counts for the chosen brand.', 'The system gives the ID. You give the dates and the budget of each zone.'])],
    steps: ['Press **Add campaign / activity**.', 'Fill in the name, the type of activity and the start and end date.', 'Write the budget for each zone it runs in, and save.', 'If it runs longer, change the end date.'],
    ex: ['Why is my campaign not in the revenue form?', ['It was valid from 1 to 31 December.', 'The report is for January, so it does not show.', 'If it really continued, correct its end date here.']],
    fix: [['You cannot delete a campaign', 'Expenses were already reported for it.']]
  }));
  add('Your brand', 'b-offer', 'Commission / Trade Offer / Offer', BR, c => ({
    v: 'offers', p: 'What you give to dealers, retailers or customers. It is kept apart from campaigns, but is reported in the same revenue form.',
    fig: [grid(['Kind', 'Example'], [['Commission', '2% on yearly sales for dealers'], ['Trade offer', 'Tk 5 a bag in the North zone'], ['Offer', 'A free gift for customers in January']])],
    steps: ['Press **Add offer** and choose the kind.', 'Write the terms, the dates and the budget of each zone.', 'Save. It appears in the revenue form of every month it is valid in.'], fix: []
  }));

  /* ---- PR ---- */
  add('Your PR pages', 'p-pipe', 'PR Pipeline', PR, c => ({
    v: 'pipeline', p: 'Every press release, statement and feature as a card that moves to the right.',
    fig: [flow([['Draft', '', 'n'], ['Internal review', '', 'a'], ['Legal + sponsor', 'both must approve', 'p'], ['Approved', '', 'v'], ['Published', 'add the link', 'g'], ['Monitored', '', 'n']])],
    steps: ['Press **+ Release** and fill in the title, content type, brand, pillar and target date.', 'Move the card forward with its button.', 'Tick **Legal approved** and **Sponsor approved** when you really have them.', 'After publishing, add the **Published link**.'],
    fix: [['You moved a card by mistake', 'Open it with the pencil and set the stage back.']]
  }));
  add('Your PR pages', 'p-cov', 'Coverage & Sentiment', PR, c => ({
    v: 'coverage', p: 'Every time the media writes about us, with the tone: positive, neutral or negative.',
    fig: [screen('Coverage Log & Sentiment', [{ n: 1, bar: ['+Coverage'] }, { n: 2, bars: [['Positive', 70, '14 of 20', 'g'], ['Neutral', 20, '4 of 20', 'n'], ['Negative', 10, '2 of 20', 'r']] }], ['Adds one story: outlet, headline, date, brand, pillar and tone.', 'The share of each tone.'])],
    steps: ['Press **+ Coverage** for each story.', 'Add the link and choose the tone.', 'Log negative stories too. Without them the numbers mean nothing.'], fix: []
  }));
  add('Your PR pages', 'p-crisis', 'Crisis Center', PR, c => ({
    v: 'crisis', p: 'For anything that can hurt our name. It shows how serious it is, who may speak and what may be said.',
    fig: [grid(['Level', 'When', 'Who speaks'], [['L1 Routine', 'A local complaint with no real reach', 'Brand or PR role'], ['L2 Elevated', 'Local media or dealers, limited spread', 'PR lead or nominated spokesperson'], ['L3 Severe', 'National media, regulator, safety or legal claim', 'CBDO or nominee'], ['L4 Critical', 'A threat to the whole group', 'CBDO or Board-designated spokesperson']])],
    steps: ['Press **+ Incident**, choose the level and write when it started.', 'Check the **Spokesperson Matrix** before anyone talks to the media.', 'Use a text from **Holding Statements**. Legal must have signed it off.', 'Write the time of the first response.'],
    know: ['L3 and L4: tell Risk, Legal and the sponsor at once.', 'Plan practice runs in the **Drills** tab.'], fix: []
  }));
  add('Your PR pages', 'p-stake', 'Stakeholders & Media', PR, c => ({
    v: 'stakeholders', p: 'The people behind your work: partners and officials in one tab, journalists in the other.',
    fig: [screen('Stakeholders & Media', [{ n: 1, tabs: ['Stakeholders', 'Media Contacts'] }, { n: 2, bar: ['+Stakeholder'] }], ['Two lists.', 'Adds a contact to the open list.'])],
    steps: ['Open the right tab and add the contact.', 'Correct it when someone changes job or outlet.'], know: ['Write only business contact details.'], fix: []
  }));
  add('Your PR pages', 'p-award', 'Awards: registry and tracker', PR, c => ({
    v: 'registry', p: 'The **Award Registry** lists awards we could enter. The **Award Tracker** follows each entry we make.',
    fig: [flow([['Registry', 'add the award', 'n'], ['Legal screening', 'must be Cleared', 'a'], ['Tracker', 'add the submission', 'p'], ['Checklist', 'six points', 'p'], ['Submitted', 'before the deadline', 'v'], ['Won or lost', 'record it', 'g']])],
    steps: ['Registry → **+ Award**: name, awarding body, sector and brand.', 'Wait until Legal has cleared it.', 'Tracker → **+ Submission**: set the deadline and tick the six points as they are met.', 'Record the result.'],
    know: ['Never claim an award or certificate that was not received.'], fix: []
  }));

  /* ---- the team's own workspace ---- */
  add('Your team', 'space', 'Your team’s workspace', c => !!(TEAM[c.k] && FN_REGISTERS[c.k]), workspace);

  /* ---- Strategic Planning ---- */
  add('Your team', 's-work', 'Work Register', SP, c => ({
    v: 'fn-sp/workregister', p: 'The library of everything your team delivered: one card per piece of work, with a link to the file.',
    fig: [screen('Work Register', [{ n: 1, bar: ['Categories', 'Import', 'Export', '+Add work'] }, { n: 2, tabs: ['All work 42', 'Dashboards 12', 'Reports 18'] }, { n: 3, cols: [['Dashboard', 'Sales overview, Brand X'], ['Report', 'Market study, sample']] }], ['Tools.', 'Filter by category.', 'Click a card to open the file.'])],
    steps: ['Press **Add work** and enter the name, category and link.', 'Leave the icon on **Automatic**.', 'Press **Export** now and then for a copy.'],
    fix: [['A card opens “You need access”', 'The owner of the file must share it.']]
  }));
  add('Your team', 's-note', 'Send a notice', c => SP(c) || c.admin || c.k === 'cbdo' || c.boss, c => ({
    v: 'requests', p: 'Email Center sends a notice to ' + (SP(c) || c.admin || c.k === 'cbdo' ? 'everyone, whole functions or chosen people' : 'the people who report to you') + '. It only informs: nothing goes into their calendar.',
    fig: [flow([['Write', 'title and message', 'p'], ['Choose', 'who gets it', 'p'], ['They get it', 'bell and Control Tower', 'g'], ['Follow up', 'who opened it', 'a']])],
    steps: ['Open **Email Center → Custom notice**.', 'Write the title and message, and choose who gets it.', 'Press **Send notice**. **Send notice and email** also prepares an email for your own mail.', '**Sent notices** shows who has opened it. You can remind the others or withdraw the notice.'], fix: []
  }));
  add('Your team', 's-req', 'Report request', c => SP(c) || c.admin, c => ({
    v: 'requests', p: 'Asks people to send their Marketing Led Revenue and KPIs, and shows who has done it.',
    fig: [flow([['Choose', 'month and teams', 'p'], ['Send', 'bell and Control Tower', 'p'], ['People report', 'each part ticks itself', 'g'], ['Follow up', 'who is missing', 'a']])],
    steps: ['On day 27 open **Email Center → Report request** and check the month.', 'Choose **All Marketing** or some teams, and read the message.', 'Press **Send in MMS**. **Send by email** prepares a message for your own mail.', 'Come back later to see who is still missing.', c.admin ? '**Deadlines** at the top: press **Extend** to give everyone more time for one month.' : '**Deadlines** at the top shows the last day of each month. The System Admin can extend it.'], fix: []
  }));
  add('Your team', 's-lock', 'Month lock and team scores', SP, c => ({
    v: 'kpi', p: 'Your team closes the month: you check the approved KPIs and lock them, so the figures cannot change any more.',
    fig: [flow([['Submitted', 'by the person', 'p'], ['Approved', 'by the supervisor', 'g'], ['Locked', 'by Strategic Planning', 'n']])],
    steps: ['My KPIs → **Team scores**: see the scores of everyone.', 'My KPIs → **Month lock**: choose the month.', 'When the approvals are in, press **Lock approved KPIs**.', 'My KPIs → **Marketing Team KPI**: see the section scores, click a person to read their KPI submission, and press **Download Excel report**.', 'My KPIs → **CBDO’s KPI**: enter the CBDO’s figures from HR’s sheet, check the targets with **Edit KPI details**, and press **Submit KPIs**. Only the CBDO, your team and the System Admin see this tab.'],
    know: ['Reports of people with no supervisor on file come to your team in **Team approvals**.', 'On System Architecture → **Revenue · Share · Equity** your team keeps market share and brand health current. Marketing Led Revenue counts itself.'], fix: []
  }));
  add('Your team', 's-org', 'People Management and Office of the CBDO', c => SP(c) || c.all, c => ({
    v: 'org', p: 'The organogram with every position, and the CBDO’s own page with the department’s KPI, direct reports and waiting sign-offs.',
    fig: [grid(['Page', 'What you find there'], [['People Management', 'Who holds which position, vacancies, and each person’s profile'], ['Office of the CBDO', 'Department KPI, direct reports with done and due work, sign-offs waiting']])],
    steps: ['**People Management:** click a person to open their profile.', '**Office of the CBDO:** check **People scored**, then look for a large gap between done and due.'],
    know: ['The System Admin changes the organogram.'], fix: []
  }));
  add('Your team', 'x-all', 'Every team’s workspace', c => c.all && !c.admin, c => ({
    v: 'overall', p: 'You can open the workspace and registers of all nine functions.',
    fig: [grid(['Function', 'What its registers show'], Object.keys(FN_REGISTERS).map(k => [FN_KEYS[k], FN_REGISTERS[k].map(r => r.label).join(', ')]))],
    steps: ['Open **Functions Overview** to compare the teams.', 'Open a function in the menu for its records.'], know: [c.role === 'leadership' ? 'Your role is for reading: you cannot change these registers.' : 'Each function keeps its own registers up to date.'], fix: []
  }));

  /* ---- month end ---- */
  const MLR_WHEN = 'It opens on the **27th** and is due by the **28th** of the month. If the System Admin extends a month, the page shows the new last day.';
  add('Month end', 'mlr-b', 'Send your Marketing Led Revenue', BR, c => ({
    v: 'mlr', p: 'You report what marketing earned for each brand or SKU you cover: offline and digital together. ' + MLR_WHEN,
    fig: [screen('Submit Brand (offline + digital)', [{ n: 1, form: [['Brand total sales (BDT)', '5,00,00,000'], ['Gross profit %', '18'], ['New customers', '12']] }, { n: 2, table: ['Zone sales', 'Average month', 'This month'], rows: [['North', '2,00,00,000', '2,60,00,000'], ['South', '2,20,00,000', '2,40,00,000']] }, { n: 3, table: ['Campaign or offer', 'Expense this month'], rows: [['Winter dealer push', '1,00,000']] }, { n: 4, bar: ['+Submit to your supervisor'] }],
      ['For each brand.', 'The zones together must match the total sales. In this sample: 2.6 + 2.4 = 5 crore.', 'What was valid this month is listed for you. Write 0 if nothing was spent.', 'Sends the whole report.']),
      flow([['You send', 'by the 28th', 'p'], ['Sign-off', 'by your supervisor', 'a'], ['KPI', 'fills in by itself', 'g']])],
    steps: ['From the 27th the form opens by itself when you sign in. Press **Later** to close it; **Submit Brand (offline + digital)** opens it again.', 'Enter total sales and gross profit %.', 'Open **Zone sales** and fill in each zone, or upload a CSV.', 'Write the expense of each campaign and offer.', 'Press **Submit to** your supervisor.'],
    ex: ['No campaign details this month', ['Tick **Direct entry** for that brand.', 'Give the Marketing Led Revenue in BDT, an evidence link and a short note.', 'To report from a customer sales table, tick **Recruitment** instead.']],
    know: ['If the CBDO is your supervisor, the figure counts at once and shows **Waiting to approve**. With another supervisor it counts after approval.', 'Akij Mediplex, Akij Air and ORCA have a shorter form: Mediplex uploads its sales report files; Akij Air and ORCA give the revenue, a link and a note.'],
    fix: [['The zones do not match', 'Add up the zone sales. They must equal the total sales.'], ['A campaign is missing', 'Its dates do not cover this month. Correct them in the Campaign Register.'], ['It was sent back', 'Open the bell → **My reviews**, read the note, correct it and send it again.']]
  }));
  add('Month end', 'mlr-p', 'Send your Marketing Led Revenue', PR, c => ({
    v: 'mlr', p: 'You report the revenue that PR brought in for each brand. ' + MLR_WHEN,
    fig: [screen('Submit PR', [{ n: 1, table: ['Brand', 'Marketing Led Revenue (BDT)', 'Remarks'], rows: [['Brand A', '5,00,000', 'Two dealers after the feature'], ['Brand B', '0', '']] }, { n: 2, bar: ['+Add brand'] }, { n: 3, form: [['Evidence link', 'https://drive…']] }, { n: 4, bar: ['+Submit to your supervisor'] }],
      ['One row for each brand. Write 0 if there was none. For a brand with SKUs give one amount for the brand, or one for each SKU.', 'Adds a row.', 'One link for the whole report. It is required.', 'Sends the report.']),
      flow([['You send', 'by the 28th', 'p'], ['Sign-off', 'by your supervisor', 'a'], ['KPI', 'your PR revenue fills in', 'g']])],
    steps: ['From the 27th the form opens by itself when you sign in. Press **Later** to close it; **Submit PR** opens it again.', 'Press **Add brand** for each brand and type the revenue.', 'Paste one evidence link.', 'Press **Submit to** your supervisor.'],
    know: ['Your own KPI counts only the PR revenue, not the Brand revenue.', 'If the CBDO is your supervisor, the figure counts at once and shows **Waiting to approve**. With another supervisor it counts after approval.'],
    fix: [['It was sent back', 'Open the bell → **My reviews**, read the note, correct it and send it again.']]
  }));
  add('Month end', 'mlr-o', 'Marketing Led Revenue', c => !c.reports, c => ({
    v: 'mlr', p: 'You do not send this report. The Brand Custodians and PR send it for each brand, and your figure and your target add up by themselves.',
    fig: [tree([[['Brand report', 'p'], ['PR report', 'v']], [['Brand total = Brand + PR', 'g']], [['Your figure and target: the sum of your brands', 'g']]])],
    steps: ['Open the page and choose the month.', 'Compare **My Marketing-Led Revenue** with your target.', 'If it looks too low, see under **Who has reported** which report is still missing.'],
    know: ['Only the Brand and PR teams submit this and have a target of their own. Yours is the Brand targets of your brands added up.', 'No brand on your name? Then you submit your own figure: type the achievement of the Marketing-Led Revenue KPI in **My KPIs**.', 'A figure marked **Waiting to approve** already counts.'].concat(c.k === 'cbdo' ? ['Your own KPIs fill in from the team: My KPIs → **CBDO & team KPI**. They are final when everyone has reported.', 'Reports of your direct reports come to you in the bell → **Sign-off**. Press **View report** before you decide.'] : []),
    fix: [['A brand is missing', 'Ask the System Admin which brands should be on your name.']]
  }));

  add('Month end', 'cbdokpi', 'CBDO’s KPI', c => c.k === 'cbdo' || c.admin, c => ({
    v: 'kpi', p: 'The CBDO’s own KPIs, in the same columns as HR’s KPI sheet. Only the CBDO, Strategic Planning and the System Admin see this tab, and each of them can submit.',
    fig: [flow([['Actual', 'type the figure', 'p'], ['Evidence', 'link and data source', 'p'], ['Submit KPIs', 'score fills in', 'g']])],
    steps: ['Open My KPIs → **CBDO’s KPI** and choose the month.', 'Type the **Actual** of each KPI in the unit of its target. Add the evidence link and data source.', 'Press **Submit KPIs**. You can fill in some KPIs now and the rest later.', 'Press **Download Excel** for the same sheet as HR’s.'],
    know: ['The score is actual ÷ target × weightage, never more than the weightage.', c.admin ? '**Edit KPI details** changes KPIs, weights and targets. The weights must add up to 100.' : 'Strategic Planning and the System Admin set the targets and enter the supervisor’s figure.'], fix: []
  }));
  add('Month end', 'kpi', 'My KPIs', any, c => ({
    v: 'kpi', p: 'You report each KPI of the month here, with the activities and evidence behind it. A month opens on the 27th and stays open until the 26th of the next month, or longer if the System Admin extends it: the page then shows the new last day.',
    fig: [screen('My KPIs', [{ n: 1, tabs: ['Submit KPIs', 'Previous KPIs', 'MMS score'].concat(c.boss ? ['Team approvals'] : []) }, { n: 2, form: [['KPI', 'Your KPI'], ['Target', '200'], ['Weight', '30%'], ['Achievement', '180']] }, { n: 3, table: ['Activity', 'Evidence link'], rows: [['What you did for this KPI', 'https://…']] }, { n: 4, bar: ['Total KPI score 27% of 100%', '+Submit KPI report'] }],
      ['Report, look back at your KPI score, and see your MMS score.', 'One card for each KPI.', 'The work behind the result. Dates are optional.', 'You can send it again until the month is locked.']),
      flow([['Submitted', 'by you', 'p'], ['Approved', 'by your supervisor', 'g'], ['Locked', 'month closed', 'n']], 'If your supervisor asks for a revision, correct it and send it again.'),
      stack([['Effectiveness', 50, 'g'], ['Efficiency', 50, 'p']], 'Your MMS score. Approved KPIs give up to 25 of the 50 effectiveness points.')],
    steps: [].concat(c.reports ? ['First send your **Marketing Led Revenue**.'] : [], ['Open **My KPIs** and check the month at the top.', '**Marketing-Led Revenue** is filled in for you. Type it only if no brand is on your name.', 'For each other KPI write the achievement: its **KPI score** shows at once beside the box. Add a row for each activity with a link.'].concat(c.k === 'crm' ? ['**Customer Acquisition** is filled in for you: its target and achievement are the sums of the Brand team’s.'] : c.k === 'brand' ? ['Your **Customer Acquisition** target and figure also add up in the CRM team’s KPI.'] : [], [ 'Fill in the plan for the next 3 months where a month has no target.', 'Check the **Total KPI score** in the bar at the bottom, then press **Submit KPI report**.', 'In **Previous KPIs** see your **KPI score** of each month and press **Download my KPIs (Excel)**.'])),
    know: ['KPI score: achievement ÷ target, never above 100%, × weight, added up over your KPIs. A KPI you do not report counts as 0.'],
    fix: [['“No KPIs set for you yet”', 'Ask the System Admin to add them.'], ['My MMS score is low', 'Open **MMS score**: it shows where you lost points, what you can win back now, and how.']]
  }));
  add('Month end', 'score', 'People Scorecard', any, c => ({
    v: 'people', p: 'Your MMS score out of 100: effectiveness + efficiency. Nobody types it. It starts at 0 each month and grows with each day’s work.',
    fig: [stack([['KPI achievement', 25, 'g'], ['Linked to an objective', 10, 'p'], ['Approved work', 10, 'v'], ['Innovation', 5, 'a']], 'Effectiveness, 50 points: did the work matter?'),
      stack([['Work finished', 20, 'g'], ['On time', 15, 'p'], ['Evidence', 5, 'v'], ['Right first time', 5, 'a'], ['Quick response', 5, 'n']], 'Efficiency, 50 points: was it done well and on time?'),
      screen('Bands', [{ bars: [['Exemplary', 100, '80 and above', 'g'], ['Strong', 80, '65 to 79', 'g'], ['Adequate', 65, '50 to 64', 'p'], ['Developing', 50, '35 to 49', 'a'], ['Weak', 35, 'below 35', 'r']] }])],
    steps: ['Open **My KPIs → MMS score**: it lists each point you lost, and how to win points again. MAYA tells you too; ask her “where did I lose points”.', 'Press the **trophy** at the top for the leaderboard. The top 10 of each month and the top 20 of each year get a badge on their profile.', 'Give every activity an objective.', 'Mark work done on its day, with a link.', 'Plan at least **12 activities** in a full month; fewer are counted as not done.', '**Finish on the day.** From January 2027 late work gives no points. “Finished” means the day someone marks the activity **Done** in the MMS. Work finished on time but marked the next day counts as late, so update on the same day. If the plan changes, change the date before it passes.', 'Plan 30% of your activities as Innovative.'],
    know: ['From January 2027, a month with done work that has no evidence link is capped at 80.', 'Your supervisor can add **grace points** with a reason, up to a score of 100.', 'All rules: **Governance & RACI → Points & Rewards**.'],
    fix: [['“Not scored yet”', 'You have no done work in that month.']]
  }));

  /* ---- supervisors, leads, assigners ---- */
  add('Leading people', 'boss', 'Approve and support your team', c => c.boss, c => ({
    p: 'People report to you, so their work waits for your decision. Their scores count only after you decide.',
    fig: [grid(['What', 'Where you decide', 'Your choices'], [['Activities' + (c.reports || c.k === 'cbdo' ? ' and Marketing Led Revenue' : ''), 'Bell → **Sign-off**', 'Approve, Revision, Reject'], ['KPI reports', 'My KPIs → **Team approvals**', 'Approve, or ask for a revision'], ['Rating, five points', 'My KPIs → **Team approvals**', 'Counts 15 of 100 in the monthly score'], ['Leave and movement', 'Bell → **Leave**, **Movement**', 'Approve, Reject']])],
    steps: ['Every day: open the bell → **Sign-off**. Open the evidence, then decide.', 'For a **Revision**, write what must change.', 'From the 27th: open My KPIs → **Team approvals**. **Approve all** approves one person’s whole report. You have 3 working days for each KPI report.', 'Rate each person once a month.', 'See the **Team & department** tab on the Control Tower for the whole picture.'],
    know: ['Going away? On **Team approvals** name a **delegate**, for up to 90 days.', 'Use **Reject** only when the work should not count at all.'], fix: []
  }));
  add('Leading people', 'assign', 'Assign tasks', c => c.assign, c => ({
    v: 'calendar', p: c.k === 'sp' || c.k === 'cbdo' ? 'You can give a task to one person, several people or a whole function.' : 'You can give a task to the people who report to you.',
    fig: [flow([['Assign task', 'you fill it in', 'p'], ['Receive', 'by the person', 'p'], ['Done', 'with evidence', 'g'], ['Sign-off', 'by you', 'a']])],
    steps: ['Open the bell or the Calendar and press **Assign task**.', 'Choose the people, write the task and set the date.', 'Follow it in the bell → **Sent by me**.'], fix: [['The person has not received it', 'It is waiting in their bell under **Task orders**. Remind them.']]
  }));
  add('Leading people', 'lead', 'Function Lead', c => c.lead, c => ({
    v: 'fn-' + c.k, p: 'As Function Lead you can also change your team’s records.',
    fig: [grid(['You can change', 'Where'], [['Every line in your team’s registers', 'Your team’s workspace'], ['The calendars of your team', 'Search employee, top'], ['The tools your team uses', 'MarTech Stack']])],
    steps: ['Check the registers once a week for lines with no owner or a late date.', 'Keep the MarTech Stack current: tool, owner role and adoption status.'], fix: []
  }));
  add('Leading people', 'admin', 'System Admin', c => c.admin, c => ({
    v: 'admin/manual', p: 'Your admin work has its own book: the **Admin Manual** in the Admin Panel. This manual covers what you do as a team member.',
    fig: [flow([['Admin Panel', 'in the menu', 'p'], ['Manual', 'the last tab', 'p'], ['Chapter', 'one for each section', 'g']])],
    steps: ['Open **Admin Panel** → **Manual**.', 'To check what another team reads, use **Show the manual of** at the top of this page.'], fix: []
  }));

  /* ---- MAYA ---- */
  add('MAYA', 'maya', 'Meet MAYA, your assistant', any, c => ({
    p: 'MAYA is the helper at the bottom right. Ask her in English, Bangla or Banglish. She knows only what you may open yourself.',
    fig: [screen('MAYA', [{ n: 1, note: 'You: my day' }, { n: 2, note: 'MAYA: You have 3 activities today and 1 overdue…' }, { n: 3, bar: ['📎 File', '🎙 Speak', '🔈 Listen', 'বাং'] }], ['Type or speak.', 'Tap a button under her answer to go on.', 'Read a file, speak, hear the answer, or switch to Bangla.']),
      grid(['Ask her', 'For example'], [['Your day', '“My day”, “plan my day”, “overdue”, “this week”'], ['Find a page', '“Where do I add evidence?”'], ['Show me how', '“Show me how to add an activity”: she lights up each button'], ['Do it for me', '“Add budget review on Sunday for 2 hours”, “mark vendor follow-up done”'], ['Leave and meetings', '“Leave on 5 and 6 January”, “call a meeting with Brand tomorrow at 3pm”'], ['Your score', '“My performance”, “my work without evidence”'], ['Meanings and rules', '“What is ROMI?”, “reserved decisions”, “is 16 December a holiday?”'], ['A problem', '“Report a problem”: it goes to the System Admin']])],
    steps: ['Click MAYA and type your question in a few words.', 'When she offers to do something, check what she shows and press **Send** or confirm.', 'Tap 👍 or 👎 under the answer.'],
    fix: [['She did not understand', 'Use fewer words, or ask “what can you do”.']]
  }));
  add('MAYA', 'maya-you', 'MAYA for your work', any, c => {
    const t = TEAM[c.k], who = c.k === 'sp' || c.k === 'cbdo' || c.admin;
    return { p: 'Questions that fit what you do.', look: 'Questions to try',
      fig: (t ? [screen('Ask MAYA', [{ bar: t.ask }])] : []).concat(grid(['Try this', 'What you get'], [].concat(
        who ? [['“Team performance”  ·  “who needs attention”', 'How each team and person is doing'], ['“Activities without evidence this week”', 'A list, with **Ask for evidence** beside each']] : [],
        c.all ? [['“Highest ROMI brand in November”  ·  “compare brand A with brand B”', 'Figures from the monthly reports']] : [],
        c.boss ? [['“My sign-offs”  ·  “KPI approvals”', 'What waits for your decision'], ['“Rate Nila 4 4 5 3 4”', 'The five-point rating of a team member']] : [],
        BR(c) ? [['“Fill my report from this”', 'Attach your sales sheet: total sales, gross profit % and new customers go into your draft'], ['“Check this against the reports”', 'Compares your sheet with what was sent']] : [],
        [['“Add this to my calendar”', 'Attach a plan with activities and dates. You see the list before anything is added'], ['“Total by month”  ·  “top 5”', 'Attach an Excel, CSV, Word, PDF or image and ask about it'], ['“My alerts”  ·  “stop the morning brief”', 'Choose which reminders you get in the bell → MAYA']]))),
      steps: ['Press 📎 or drop a file on the chat, then ask your question.', 'For a Google Sheet, share it as “Anyone with the link” and paste the link.'],
      know: ['A file you attach stays on your computer.', 'General questions are looked up on Wikipedia. Names, brands and your work are never sent there.', 'MAYA can be wrong. Check a figure on its page before you use it in a report.'], fix: [] };
  });

  /* ---- the rest ---- */
  add('Good to know', 'evid', 'Evidence & Docs', any, c => ({
    v: 'evidence', p: c.all || c.k === 'sp' ? 'Two lists: the official documents of the department, and the evidence people attached to their work.' : 'Every file and link that you and your teammates attached to your work.',
    fig: [flow([['Calendar', 'you paste a link', 'p'], ['Evidence & Docs', 'it is listed here', 'g'], ['Supervisor', 'opens it to decide', 'a']])],
    steps: c.all || c.k === 'sp' ? ['**Document register:** ' + (c.role === 'leadership' ? 'find a document and open it.' : 'find a document, or see which one needs refreshing.'), '**Submitted by employees:** open a link to check it.'] : ['Find your file by its task.', 'Open the link to check that it still works.'],
    know: [BR(c) ? 'Teammates here means the people on the same brands.' : 'Evidence is a link. If the file is deleted or made private, the proof is gone.'], fix: []
  }));
  add('Good to know', 'handbook', 'The reading pages', any, c => ({
    v: 'governance', p: 'Rules, tools and meanings. You look things up here; you do not need to fill in anything.',
    fig: [grid(['Your question', 'Page'], [['May I decide this? Who approves it?', 'Governance & RACI'], ['Which tools do we have, and who owns them?', 'MarTech Stack'], ['Which tools should my team use?', 'Technology by Function'], ['What does this word mean? When is the holiday?', 'Reference & Glossary'], ['What do the other teams do?', 'Functions Overview'], ['How does it all fit together?', 'System Architecture']])],
    steps: ['In the **RACI Matrix** read the row of the step: **R** does the work, **A** answers for it, **C** is asked, **I** is told.'], fix: []
  }));
  add('Good to know', 'profile', 'Your profile', any, c => ({
    p: 'Your profile shows your job, supervisor, team and ID. Your employee ID (enroll) links all your records.',
    fig: [flow([['Your name', 'top right', 'n'], ['My profile', '', 'p'], ['Add your picture', '', 'g'], ['Add Role Profile and JD', 'text or link', 'g'], ['Download it', 'PDF or Word', 'g']])],
    steps: ['Click your name at the top right → **My profile**.', 'Add your picture.', 'Scroll down and press **Add Role Profile / Job Description**. Paste a link to each file, or the text, and press **Save**.', 'To share your profile, press **PDF** or **Word** next to **Download profile**. You get a CV with your position, role profile, JD and all your activities. Tick **Add evidence links** first if the reader should open your evidence.', 'Check your designation and supervisor. If something is wrong, tell the System Admin.'],
    know: ['The downloaded profile has no scores, targets or revenue figures. Read it before you share it: it shows the names of your activities.', 'If you paste a link, make sure your supervisor can open the file.'], fix: []
  }));
  add('Good to know', 'help', 'When something goes wrong', any, c => ({
    p: 'Try these first. If it is still wrong, tell the System Admin through MAYA.',
    fig: [grid(['You see', 'Do this'], [['The page looks old', 'Reload it: Ctrl + F5'], ['“Could not load”', 'Check your internet, then reload'], ['A button is missing', 'Your role cannot do that, or the month is not open yet'], ['A figure is wrong', 'Check the record behind it, then tell the System Admin']])],
    steps: ['Open MAYA and write “report a problem”.', 'Say which page you were on and what the message said.', 'Later ask “what happened to my report?”'],
    know: ['Never send your password or a sign-in code to anyone, also not in a problem report.'], fix: []
  }));

  /* ---------- the first page: what you have, what you have to do ---------- */
  function duties(c) {
    const t = TEAM[c.k];
    return [
      ['Every day', [].concat(['Open the **Control Tower** and press **Update my work**.', 'Mark finished work **Done** and add the evidence link.', 'Clear the **bell**.'], t ? [t.day] : [], c.boss ? ['Decide your team’s sign-offs, leave and movement.'] : [])],
      ['Every week', [].concat(['Plan next week in the **Calendar**.'], t ? [t.week] : [], c.k === 'cbdo' ? ['Look at the **Office of the CBDO** and ask MAYA “who needs attention”.'] : [], c.boss ? ['Look for late work in your team.'] : [])],
      ['Every month', [].concat(SP(c) || c.admin ? ['**Day 27:** send the **Report request** from the Email Center.'] : [], c.reports ? ['**27th to 28th:** send your **Marketing Led Revenue**.'] : [], ['**From the 27th:** send your **KPI report**.' + (c.reports ? '' : ' The revenue KPI fills in by itself.')], c.boss ? ['Approve your team’s **KPI reports** and rate each person.'] : [], SP(c) ? ['After the approvals: **lock** the month.'] : [], ['Read your **People Scorecard**.'])]
    ];
  }
  function glance(c, list) {
    const menu = menuOf(c), byView = {};
    list.forEach(x => { if (x.o.v && !byView[x.o.v]) byView[x.o.v] = x.id; });
    byView.tracker = byView.registry; byView.cbdo = byView.org; byView.admin = 'admin'; byView.overall = byView.overall || 'handbook'; ['martech', 'techbyfunction', 'reference'].forEach(v => { byView[v] = 'handbook'; }); byView['fn-' + c.k] = byView['fn-' + c.k] || 'space';
    const known = id => list.some(x => x.id === id);
    return `<section class="mn-ch km-glance"><div class="mn-head"><small>Your own manual</small><h2>Your MMS at a glance</h2></div>
      <p class="mn-lead">${f('This manual shows only what you have and what you have to do' + (c.preview ? '' : ', as **' + c.title + '**') + '. Read this page first. Then open a chapter when you need it.')}</p>
      <h3>What you have to do</h3>
      <div class="km-do">${duties(c).map(d => `<div><h4>${esc(d[0])}</h4><ul>${d[1].map(x => `<li>${f(x)}</li>`).join('')}</ul></div>`).join('')}</div>
      <h3>What you have</h3>
      <div class="km-have">${menu.map(g => `<div><h4>${esc(g[0])}</h4><ul>${g[1].map(i => { const id = byView[i[0]]; return `<li>${id && known(id) ? `<button type="button" data-km-go="${id}">${esc(i[1])}</button>` : `<span>${esc(i[1])}</span>`}</li>`; }).join('')}</ul></div>`).join('')}</div>
      <p class="km-tip">${f('Press a page name to read its chapter. You also have the **bell**, **leave and movement** and **MAYA** on every page.')}</p></section>`;
  }

  /* ---------- drawing the manual ---------- */
  function book(c) {
    return CH.filter(x => x.when(c)).map(x => ({ id: x.id, g: x.g, t: x.t, o: x.make(c) })).filter(x => x.o && (!x.o.v || asReader(c, () => { const v = x.o.v; return viewAllowed(v === 'fn-sp/workregister' ? v : v.split('/')[0]); })));
  }
  const ul = a => `<ul>${a.map(x => `<li>${f(x)}</li>`).join('')}</ul>`;
  function chapter(x, n, c, list) {
    const o = x.o;
    if (o.glance) return glance(c, list);
    return `<section class="mn-ch"><div class="mn-head"><small>Chapter ${n} · ${esc(x.g)}</small><h2>${esc(x.t)}</h2></div><p class="mn-lead">${f(o.p)}</p>
      ${o.fig && o.fig.length ? `<h3>${o.look || 'What it looks like'}</h3>${o.fig.join('')}` : ''}
      <h3>What you do</h3><ol class="mn-list">${o.steps.map(s => `<li>${f(s)}</li>`).join('')}</ol>
      ${o.ex ? `<div class="mn-ex"><h3>${icon('sparkle', 16)} Example: ${esc(o.ex[0])}</h3>${ul(o.ex[1])}</div>` : ''}
      ${o.know && o.know.length ? `<div class="mn-ad"><h3>${icon('check', 16)} Good to know</h3>${ul(o.know)}</div>` : ''}
      ${o.fix && o.fix.length ? `<h3>If something is wrong</h3><dl class="mn-fix">${o.fix.map(p => `<div><dt>${esc(p[0])}</dt><dd>${f(p[1])}</dd></div>`).join('')}</dl>` : ''}</section>`;
  }
  const plain = o => JSON.stringify(o).replace(/<[^>]+>/g, ' ').replace(/\*\*/g, '').toLowerCase();
  function toc(list) {
    const q = KM.q.trim().toLowerCase(), hit = list.filter(x => !q || (x.t + ' ' + plain(x.o)).toLowerCase().includes(q));
    let g = '';
    return hit.map(x => (x.g !== g ? `<h4>${esc(g = x.g)}</h4>` : '') + `<button type="button" data-km-go="${x.id}"${x.id === KM.now ? ' class="on" aria-current="true"' : ''}><i>${list.indexOf(x) + 1}</i><span>${esc(x.t)}</span></button>`).join('')
      || '<p class="mn-none">Nothing found. Try one simpler word, or ask MAYA.</p>';
  }
  function preview(c) {
    if (!isAdmin()) return '';
    return `<div class="km-as"><label for="kmAs">Show the manual of</label><select class="input" id="kmAs"><option value="">Me</option>${Object.keys(TITLE).map(k => `<option value="${k}"${k === KM.as ? ' selected' : ''}>${esc(TITLE[k])}</option>`).join('')}</select>
      ${KM.as && KM.as !== 'cbdo' ? `<label class="km-sup"><input type="checkbox" id="kmSup"${KM.sup ? ' checked' : ''}> With a team to supervise</label>` : ''}<small>Only a System Admin sees this choice.</small></div>`;
  }
  function render() {
    const c = reader(), list = book(c), i = Math.max(0, list.findIndex(x => x.id === KM.cur)), x = list[i], prev = list[i - 1], next = list[i + 1];
    KM.now = x.id;
    let g = '';
    return `<div class="card mn km">
      <div class="mn-bar0"><div><h3>Know Your MMS</h3><p class="card-sub">User manual for ${c.preview ? 'the ' : ''}<b>${esc(c.title)}</b>${c.boss && c.k !== 'cbdo' ? ' · supervisor' : ''} · ${list.length} chapters. Names and figures in the pictures are made up.</p></div>
        <button type="button" class="btn" data-km-print>${icon('file', 15)}<span>Print or save as PDF</span></button></div>
      ${preview(c)}
      <div class="mn-wrap">
        <nav class="mn-nav" aria-label="Chapters of your manual">
          <div class="search-box">${icon('search', 16)}<input type="text" id="kmSearch" value="${esc(KM.q)}" placeholder="Search your manual…" aria-label="Search your manual" autocomplete="off"></div>
          <select class="input mn-pick" id="kmPick" aria-label="Chapter">${list.map((y, k) => (y.g !== g ? (g ? '</optgroup>' : '') + `<optgroup label="${esc(g = y.g)}">` : '') + `<option value="${y.id}"${y === x ? ' selected' : ''}>${k + 1}. ${esc(y.t)}</option>`).join('')}</optgroup></select>
          <div class="mn-toc" id="kmToc">${toc(list)}</div>
        </nav>
        <article class="mn-main" id="kmMain" tabindex="-1">
          ${x.o.v && !c.preview ? `<a class="btn sm mn-open" href="#/${x.o.v}">${icon('external', 14)}<span>Open this page</span></a>` : ''}
          ${chapter(x, i + 1, c, list)}
          <div class="mn-foot">${prev ? `<button type="button" class="btn" data-km-go="${prev.id}">← ${esc(prev.t)}</button>` : '<span></span>'}${next ? `<button type="button" class="btn primary" data-km-go="${next.id}">${esc(next.t)} →</button>` : ''}</div>
        </article>
      </div></div>`;
  }
  function open(id) {
    KM.cur = id;
    try { sessionStorage.setItem('mms_know', id); } catch (e) { /* ignore */ }
    renderView();
    const m = document.getElementById('kmMain');
    if (m) { m.focus({ preventScroll: true }); const y = m.getBoundingClientRect().top; if (y < 60 || y > innerHeight * .6) m.scrollIntoView({ block: 'start' }); }
  }
  function print() {
    const c = reader(), list = book(c);
    printBook('Know Your MMS', 'User manual: ' + c.title, list.map(x => x.t), list.map((x, i) => chapter(x, i + 1, c, list)).join(''));
  }
  document.addEventListener('click', e => {
    const go = e.target.closest('[data-km-go]');
    if (go) open(go.dataset.kmGo);
    else if (e.target.closest('[data-km-print]')) print();
  });
  document.addEventListener('input', e => {
    if (e.target.id !== 'kmSearch') return;
    KM.q = e.target.value;
    document.getElementById('kmToc').innerHTML = toc(book(reader()));
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'kmPick') open(e.target.value);
    else if (e.target.id === 'kmAs') { KM.as = e.target.value; KM.q = ''; open('glance'); }
    else if (e.target.id === 'kmSup') { KM.sup = e.target.checked; renderView(); }
  });

  const css = document.createElement('style');
  css.textContent = `
  .km-as{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin:0 0 16px;font-size:13.5px}.km-as select{width:auto;max-width:100%}.km-as small{color:var(--text-2)}.km-sup{display:flex;gap:6px;align-items:center}
  .km-do,.km-have{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
  .km-do>div{background:var(--primary-soft);border-radius:12px;padding:14px 16px}.km-have>div{border:1px solid var(--border);border-radius:12px;padding:12px 16px}
  .km-glance h4{margin:0 0 6px;font-size:14px}.km-glance ul{margin:0;padding-left:18px}.km-glance li{margin:5px 0}.km-have ul{list-style:none;padding:0}
  .km-have button{border:0;background:none;padding:2px 0;font:inherit;color:var(--primary);cursor:pointer;text-align:left}.km-have button:hover{text-decoration:underline}
  .km .mn-nav{position:static;max-height:none}.km .mn-grid tbody th{white-space:normal;min-width:104px;max-width:300px}
  .km-tip{margin-top:14px;color:var(--text-2);font-size:13.5px}`;
  document.head.appendChild(css);

  ARCH_TABS.push({ id: 'guide', label: 'Know Your MMS' });
  Object.assign(KM, { render, open, book: () => book(reader()), reader, menu: () => menuOf(reader()) });
})();
