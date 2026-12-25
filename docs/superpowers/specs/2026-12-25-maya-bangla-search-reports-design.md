# MAYA: Bangla replies, web lookup, report analysis — design

Date: 2026-12-25 · Approved in chat ("Sounds right, run with it. We will develop MAYA day by day").

## Intent

MAYA is the rule-based assistant in the Marketing Management System (no AI model API).
The owner wants her to grow day by day. This round adds three things:

1. She **speaks Bangla as well as English** — replies and read-aloud.
2. She can **look things up on the web** when nothing in the MMS answers.
3. She can **answer analytical questions about submitted work** — the Monthly
   Leadership Reports (MLR) and the evidence on done activities.

## Goals

- A **বাংলা / English** switch in MAYA's header. In Bangla mode her most-used answers
  come in Bangla and read-aloud uses a Bangla voice. If the user types in Bangla or
  Banglish, she answers in Bangla for that message even in English mode.
- **Web lookup** from Wikipedia (English, or Bangla Wikipedia in Bangla mode) as the
  last resort before "I don't know": a short summary, the source link, labelled
  "from the web".
- **Report questions** over `mlr_reports` the signed-in person may already see
  (database rules decide): ROMI / revenue / spend by SBU, gate and month; highest /
  lowest; totals over a month, quarter or year; who has / hasn't submitted;
  pending / approved / revision counts; late reports.
- **Evidence questions**: how many done activities have evidence, how many are links
  (and which kind: Drive, Facebook, YouTube, other) versus plain notes.

## Non-goals

- No AI model, no paid search API, no API keys.
- No reading files behind Drive links (needs everyone's Drive access).
- No file storage or upload in this round.
- Not every one of MAYA's answers gets a Bangla version now; the rest stay English
  and get Bangla over the coming days.

## Anti-goals (a failure even if it works)

- Sending people's names, company figures or anything private to the web.
  Questions that match people, SBUs, reports, activities or MMS pages never go out.
- Showing report figures a person cannot already see in the MLR pages.
- Bangla that reads like a machine translation; keep it short and everyday.

## Approaches considered

1. **Phrase-dictionary translation of every English answer** — automatic, but the
   output would be stilted Bangla and break on numbers and names. Rejected.
2. **Hand-written Bangla versions of the main answers, with a `T(en, bn)` helper**
   (chosen) — natural Bangla, grows one answer at a time, English is the fallback.
3. **A translation API** — breaks the no-API rule and sends text outside. Rejected.

Web: Wikipedia (chosen; free, no key, CORS-open) vs Google Programmable Search
(key, cost, sends every query out) vs DuckDuckGo instant answers (thin results).

Reports: query Supabase directly with the user's own session (chosen; the row rules
already limit what each person sees) vs reading the MLR page's loaded state (only
has the month open on screen).

## Decided

- Language state in localStorage (`lang`: `en` | `bn`), header switch next to 🔈.
- Bangla mode also sets the mic to Bangla and read-aloud to `bn-BD`.
- Web lookup only for general questions (what is / who is / define / explain …)
  that no other answer matched and that mention no MMS person, SBU or page;
  always shows the source link; result not cached on the server.
- Report answers show the numbers, the month(s) and a chip to open the MLR page.
- All of this lives in maya.js (sections 6o, 6p, 6q) plus a few lines in the
  existing answers to call the Bangla helper.

## Left to the builder

- Exact Bangla wording of each answer.
- Which question patterns map to which report calculation.
- How results are laid out inside the chat bubble.
