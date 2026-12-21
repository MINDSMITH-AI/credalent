# Jobs and Interviews: UX audit and redesign proposal

Status: proposal for owner review (Phase 1: audit and artboards, no production code). Companion artboards are the `RX-*.dc.html` files in [`artboards/`](artboards/). Rules: [AGENTS.md](../../AGENTS.md), [DESIGN.md](../../DESIGN.md), [ADR-003](../adr/ADR-003-frontend-feature-layers.md), [ADR-005](../adr/ADR-005-workspace-tenancy.md), [ADR-019](../adr/ADR-019-interview-calls-in-the-customers-meeting-software.md), [ADR-021](../adr/ADR-021-recruiter-chosen-chatgpt-and-claude.md), [ADR-024](../adr/ADR-024-credalent-blue-design-system.md). Paths below are under `apps/web/src/`.

## 1. Current UX audit

### 1.1 How it is built today

- Sidebar: `features/shell/domain/navigation.ts:26-28` lists Jobs (`/app/jobs`) and Interviews (`/app/interviews`). `activeScreen(pathname)` (`navigation.ts:45`) picks the longest path prefix, so every scorecard (`/app/interviews/[id]`) and live page (`/app/interviews/[id]/live`) highlights **Interviews**, whatever the recruiter came from.
- A job has six steps; step 5 is `/app/jobs/[jobId]/interviews` (`app/(recruiter)/app/jobs/(job)/[jobId]/interviews/page.tsx`). It renders the **same** `InterviewsClient` as the global page with `showJob={false}`, then `JobRoundPlanClient` ("Manage rounds").
- The scorecard lives only under the global tree: `app/(recruiter)/app/interviews/[interviewId]/` (`page.tsx`, `ScorecardClient.tsx`, `live/`). Its layout (`layout.tsx`) authorises the interview via `seesInterviewOnce` and returns a real 404.
- The calendar keeps `show` and `date` in the URL (`features/interviews/domain/calendar.ts:34`, `hooks/useInterviewCalendarController.ts:46`). The list view (`ongoing|completed|cancelled`, `domain/interviews.ts:142`) is state, not URL. The Jobs list keeps `?filter=` and `?client=` (`features/jobs-list/services/filterUrl.ts`, `shell/components/AppShell.tsx:420`).

### 1.2 Every way into and out of the pages

| #     | Page               | Way in                                                               | Source                                                                                                                                        |
| ----- | ------------------ | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| In-1  | Scorecard          | Row action "Open scorecard" in the list (global **and** job tab)     | `interviews/components/ToSchedule.tsx:144`, `SelectedInterview.tsx:194`, `UpNext.tsx:82`, `scorecardHref` `domain/interviews.ts:202`          |
| In-2  | Scorecard          | Ranking "next action" (open scorecard / open round)                  | `ranking/components/NextActionCell.tsx:42,46`                                                                                                 |
| In-3  | Scorecard          | Decision pack member rows                                            | `decision-pack/components/PackMember.tsx:20`                                                                                                  |
| In-4  | Scorecard          | Candidate profile                                                    | `app/(recruiter)/app/candidates/(profile)/[candidateId]/ProfileLive.tsx:26`                                                                   |
| In-5  | Scorecard          | Desk action cards                                                    | `desk/components/ActionCards.tsx:57`                                                                                                          |
| In-6  | Scorecard          | Interviewer email link `/app/interviews/{id}` (no context at all)    | `interviews/services/interviewerEmail.ts:60`; `pick-time/services/pickTime.ts`                                                                |
| In-7  | Scorecard          | Back from the live page                                              | `scorecard/components/LiveInterview.tsx:88,93,108`, `live/LiveClient.tsx:35`                                                                  |
| In-8  | Live               | "Start video interview" button, video rounds only; saves first       | `scorecard/components/Scorecard.tsx:302-306`, `ScorecardClient.tsx:72`                                                                        |
| In-9  | Job Interviews tab | Step bar "5. Interviews"; counts in the job card; ranking/pack links | `job-header/domain/jobHeader.ts:41`, `jobs-list/domain/jobsList.ts:83` (the card links only to `candidates` or `rubric`, never to interviews) |
| In-10 | Global Interviews  | Sidebar; ranking `schedule` next action; desk card                   | `NextActionCell.tsx:44`, `ActionCards.tsx:355`                                                                                                |

| #      | From               | Way out                                                                                            | Goes to                                            | Source                                                         |
| ------ | ------------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------- |
| Out-1  | Scorecard          | Breadcrumb "Interviews"                                                                            | `/app/interviews` (always)                         | `Scorecard.tsx:196,286`                                        |
| Out-2  | Scorecard          | "Save and close"                                                                                   | `/app/interviews` (always)                         | `useScorecardController.ts:128`, `saveAndGo` `:145`            |
| Out-3  | Scorecard          | "Start video interview"                                                                            | `/app/interviews/[id]/live`                        | `Scorecard.tsx:302`                                            |
| Out-4  | Scorecard          | Job name                                                                                           | Plain text in the subtitle, **no link**            | `Scorecard.tsx:272-277`                                        |
| Out-5  | Scorecard          | "Ranking" text link                                                                                | `/app/jobs/{id}/candidates`                        | `scorecard/services/loadScorecard.ts:106`, `Scorecard.tsx:267` |
| Out-6  | Scorecard          | Candidate profile link                                                                             | `view.profileHref`                                 | `Scorecard.tsx:697`                                            |
| Out-7  | Live               | Breadcrumb "Interviews"                                                                            | `/app/interviews` (always)                         | `LiveInterview.tsx:105`                                        |
| Out-8  | Live               | Primary button and breadcrumb back to the scorecard (save first)                                   | `/app/interviews/[id]`                             | `LiveInterview.tsx:88,93,108`                                  |
| Out-9  | Job Interviews tab | Rows open scorecards; no link to the calendar; step bar and breadcrumb `Jobs / <job> / Interviews` | `JobHeader.tsx:145-160`                            |                                                                |
| Out-10 | Global Interviews  | Job name per row (when `showJob`) is text; no link to the job workspace                            | `InterviewsList.tsx`                               |                                                                |
| Out-11 | Ranking            | Schedule next action                                                                               | `/app/interviews` (not the job, not the candidate) | `NextActionCell.tsx:44`                                        |

### 1.3 Root cause of the lost-job-context bug

The scorecard is one route, `/app/interviews/[interviewId]`, reachable from many origins, and it **knows no origin**. Three places hard-code the destination: the constant `INTERVIEWS = '/app/interviews'` (`Scorecard.tsx:196`, used at `:286`), `onSaveAndClose: () => saveAndGo('/app/interviews')` (`useScorecardController.ts:128`) and the live breadcrumb (`LiveInterview.tsx:105`). The sidebar compounds it: path-prefix matching (`navigation.ts:45`) makes Interviews the active section even when the recruiter was inside a job. Nothing carries "I came from Senior AI Engineer / Interviews", so a return can only be the global page, with its calendar date and filters reset (`replaceCalendarInUrl` state lives in the page URL the recruiter left). Fix at the shared layer: a typed origin carried to the scorecard and live pages (section 4), read by one `useOrigin()` hook that the breadcrumb, Save and close, live return, sidebar highlight and next/prev all use.

### 1.4 Findings

**P0 (breaks the task)**

1. **Origin lost.** Breadcrumb, Save and close and live breadcrumb always go to `/app/interviews` (Out-1, 2, 7). From a job, the recruiter lands in a cross-job page and must re-find the job. Calendar week, view and filters are also lost.
2. **Scorecard buries the work.** Before the first question the page stacks: rounds ribbon, guide status line, "What each answer does" (`RatingScale`, `Scorecard.tsx:529`), live task, meeting summary, transcript upload, score impact, recommendation and audit trail, then every competency expanded (`Scorecard.tsx:330-370`). On a 916-line component the interviewer has no place to start and no sense of progress.
3. **Score and recommendation visible during the interview.** The sticky right rail (`Scorecard.tsx:379+`, AIV-P1-690) shows the live score effect next to the questions, which invites anchoring the competency ratings on a number (bias risk, rule 1.5).
4. **Job tab and global page are indistinguishable.** Same component, same filters. A recruiter cannot tell "this job's interviews" from "all my interviews", and the global page has no job filter or job link, so a job-scoped task falls back to scanning.

**P1 (confusing)**

5. Sidebar highlights Interviews while the recruiter is working on a job (path prefix, `navigation.ts:45`); breadcrumbs say `Interviews / Round 1 scorecard` even from `Jobs / Senior AI Engineer / Interviews`.
6. Job name in the scorecard header is plain text (Out-4); the job is not a link. Global rows show job as text (Out-10).
7. Jobs list cards link only to Ranking or Scoring guide (In-9). Interview counts exist on the step bar but are not shown or linked from the job row.
8. No job switcher: changing job means leaving to `/app/jobs`, then re-navigating to the same step.
9. Ranking's "Schedule round" sends the recruiter to the global page, losing job and candidate (`NextActionCell.tsx:44`).
10. Email and pick-time links (In-6) open a scorecard with no origin and no summary of job, candidate, round and date; after "Save and close" the recruiter is dropped on a page they did not use.
11. Live page round-trip (scorecard to live to scorecard) is a chain of `saveAndGo` calls (`LiveInterview.tsx:88`) with no memory of the first origin.
12. Rating consequences are explained in one block far above the rating controls ("What each answer does"); the one consequential rating (Not shown lowers evidence and needs a note) is not visible at the moment of choosing.
13. Questions: strong/weak guidance and follow-ups exist (AIV-P2-152) but the interviewer cannot add an own question, ask for another suggestion or mark a question not asked (outcome is a mark per question, `useScorecardController.ts:110`).

**P2 (polish)**

14. Calendar and list rows each repeat job text; job tab hides the job but keeps the column logic (`showJob` flag) rather than one list definition.
15. No "Clear filters" control; "Ongoing / Completed / Cancelled" filters differ from the summary the recruiter needs (To schedule, Upcoming, Scorecards due, Completed).
16. Meeting summary, transcript and live task each own a panel with an empty state even when unused.
17. Audit trail is fully expanded; competencies in "Other" are collapsed by a different rule from the main ones.
18. Time zone is explicit in some cells and implicit in others.
19. Mobile: two-column layout collapses only at 1100px (`Scorecard.tsx:361`); no competency stepper.

## 2. Functionality that must be preserved

- Scorecard autosave with save status announced (`output`), "Save and close", saving before leaving (`saveAndGo` loop re-saves late edits, `useScorecardController.ts:145`).
- Submit rules: "N of M competencies are not rated, submit anyway", the early-submit ask before the scheduled time, `nothingAssessed` refusal, existing confirmation card, preview ids bound to the ratings.
- Rating scale and meaning; "Not shown" needs a note; competency-level rating (not per question); question marks; competency ratings feed the score only on submit.
- Guide: generated guide status (ready, no gaps, failed), strong/weak answer guidance, exercise, follow-ups (AIV-P2-152), "Other" competencies.
- Recommendation, existing options only; audit trail; score effect via `ScoreWithUncertainty` (backed vs up to if claims hold); evidence provenance and strength.
- Meeting summary and transcript (formats, privacy text, redaction, limits, AI proposals in the preview-confirm card, AIV-P2-097); live task (AIV-P1-196 area); video-round-only "Start video interview", meeting link visible only to members allowed (AIV-P1-197, SAFETY at `Scorecard.tsx:~320`), the call stays in the customer's own tool (ADR-019).
- Scheduling: schedule dialog, invitation preview and confirm before send, reschedule, cancel, meeting link dialog, panel dialog, time offers and candidate picks a time, time zones, duplicate prevention, audit entries, outbound switch behaviour.
- Rounds config ("Manage rounds", AIV-P2-096, AIV-P1-292) with its role limits; round ribbon; "Plan the next round".
- Calendar states and colours with icon and word, work-week setting, up next, scorecard-due waiting list, narrow-width fallback to list (AIV-P1-311, AIV-P1-354, AIV-P1-487, AIV-P1-489).
- Authorisation: job-scoped hiring owners and interviewers reach only granted jobs; 404 decided in the layout above the loading boundary; the interviews contract narrows the list again (AGENTS.md 1.3, ADR-005 point 6).
- Privacy: no candidate values in URLs, logs, storage (AGENTS.md 1.2). Interviewer emails carry opaque ids only.
- Step bar states (Done, Now, Locked...), counts, `aria-current`, six steps and Calibrate on Ranking.
- Nothing advances, rejects, contacts or schedules automatically (rule 1.5).

## 3. Navigation flows

### 3.1 Existing (what the code does)

```mermaid
flowchart TD
  J[Jobs list] --> JW[Job workspace]
  JW --> JI[Job Interviews tab]
  JI -->|Open scorecard| SC[Scorecard /app/interviews/id]
  GI[Global Interviews] -->|Open scorecard| SC
  CP[Candidate profile] --> SC
  RK[Ranking next action] --> SC
  RK -->|Schedule round| GI
  EM[Email link] --> SC
  SC -->|breadcrumb / Save and close| GI
  SC -->|Start video interview| LV[Live page]
  LV -->|Back to scorecard| SC
  LV -->|breadcrumb Interviews| GI
  SC -. name is text, no link .-> JW
```

Every exit from the scorecard and live page ends at Global Interviews, whatever the entry.

### 3.2 Proposed (scenarios A to G)

One scorecard route, one typed `from` descriptor (section 4). The scorecard reads it, shows the matching breadcrumb, and every exit goes back to it.

```mermaid
flowchart LR
  subgraph A[A: from a job]
    A1[Jobs / Senior AI Engineer / Interviews] -->|Open scorecard, from=job-interviews| A2[Scorecard]
    A2 -->|Save and close| A1
  end
  subgraph B[B: from the calendar]
    B1[Interviews calendar, week and filters] -->|from=calendar| B2[Scorecard]
    B2 -->|Save and close| B1
  end
  subgraph C[C: from the list]
    C1[Interviews list, filters] -->|from=list| C2[Scorecard]
    C2 -->|Save and close| C1
  end
  subgraph D[D: from a candidate]
    D1[Candidate profile] -->|from=candidate| D2[Scorecard]
    D2 -->|Save and close| D1
  end
```

```mermaid
flowchart TD
  subgraph E[E: direct link or email]
    E1[Email or shared link, no from] --> E2[Scorecard with summary: job, candidate, round, date]
    E2 -->|Save and close| E3[Fallback: the job's Interviews tab if the member can see the job, else Interviews]
  end
  subgraph F[F: live round trip]
    F1[Scorecard, from=X] -->|save, Start video interview| F2[Live, from=X]
    F2 -->|save, Back to scorecard| F3[Scorecard, from=X]
    F3 -->|Save and close| F4[Origin X]
  end
  subgraph G[G: job switcher]
    G1[Senior AI Engineer / Interviews] -->|switch to QA Engineer| G2{Interviews tab open to this member?}
    G2 -->|yes| G3[QA Engineer / Interviews, filters reset]
    G2 -->|no| G4[QA Engineer / nearest step, with a line saying why]
    G1 -->|unsaved change| G5[Ask: save, leave, stay]
  end
```

Sidebar rule: a scorecard or live page highlights **Jobs** when `from.kind` is `job-interviews` or `candidate` carrying a job, and **Interviews** for `calendar`, `list`, none, or a fallback to the global page. Breadcrumbs: `Jobs / Senior AI Engineer / Interviews / Round 1 scorecard` and `Interviews / Round 1 scorecard`; from a candidate: `Candidates / Layla Haddad / Round 1 scorecard`.

## 4. Proposed information architecture

### 4.1 Four places, four questions

| Place            | Question it answers       | Scope                                            | Ends                        |
| ---------------- | ------------------------- | ------------------------------------------------ | --------------------------- |
| Jobs             | "How is this job going?"  | One job, all six steps                           | Job workspace               |
| Interviews       | "What do I manage today?" | All jobs the member may see                      | Global workspace            |
| Candidates       | "Who is this person?"     | One person: applications, interviews, scorecards | Profile                     |
| Scorecard / Live | "Run this one interview"  | One interview, opened from any of the three      | Back to where it was opened |

Routes keep their paths (no breaking links, emails and tests): `/app/jobs`, `/app/jobs/[jobId]/interviews`, `/app/interviews`, `/app/interviews/[id]`, `/app/interviews/[id]/live`. Decision: the scorecard stays under `/app/interviews/[id]`, not nested under the job (see decisions table, D2).

### 4.2 Jobs landing

Open / Draft / Closed kept. Each job row or card: title, status, location or client, candidates, awaiting review, shortlisted, interviews to schedule, upcoming interviews, scorecards due, and **one** next action. Only counts the contracts already return (candidates, ranked, scorecards, interviews by status); a count with no source is not drawn (rule 1.7). Interview counts link to `/app/jobs/[id]/interviews` with the matching summary tab.

### 4.3 Job workspace header and switcher

Persistent header: breadcrumb `Jobs / <job>`, title, status, metadata, the six steps (Scoring guide, Add CVs, Evidence, Ranking, Interviews, Decision; Calibrate on Ranking). A searchable switcher (combobox, keyboard: Arrow keys, Enter, Esc, type-ahead) beside the title:

- Lists only jobs the member may see (same query as the Jobs list; never inaccessible ones).
- Keeps the equivalent step: Senior AI Engineer / Interviews becomes QA Engineer / Interviews. If the step is unavailable for the destination (for example Evidence locked before the guide is approved), it opens the nearest open step and says why in a status line.
- Resets filters (they belong to the job); if the page has unsaved edits (scoring guide, job details), asks to save, leave or stay.
- Search text stays in component state, never in the URL.

### 4.4 Job Interviews tab

Answers "what is happening with interviews for this job". Summary tabs: To schedule, Upcoming, Scorecards due, Completed (counts, same definitions as global). Filters: round, interviewer, status, search (search is state only). Rows: Candidate, Round, Date and time (explicit zone), Interviewer, Status, one next action. No job name per row. "Manage rounds" kept. A link "Open the calendar for this job" goes to `/app/interviews?show=week` with the job filter id. Empty state explains how to choose candidates and offers "Go to ranking" (the one primary). States: loading, error with retry, 404-style permission state (existing `not-found`).

### 4.5 Global Interviews

"What do I manage today across all jobs". Summary tabs: Today, Upcoming, To schedule, Scorecards due. Filters: Job, Interviewer, Round, Status, Date, Candidate search (search never in URL or browser storage). Calendar | List toggle, Today / Prev / Next. Calendar keeps FullCalendar and its states (upcoming blue, today orange, scorecard due red, done green, each with icon and word); the event and the details panel show the job title with a link to the job. List columns: Time, Candidate, Job (link), Round, Interviewer, Status, Action; overdue scorecards sort first within their tab. "Clear filters". A line under the filters says "All jobs" or "Filtered to 1 job: this is not the job workspace" with a link "Open <job>".

**One list implementation:** `InterviewsList` (today `features/interviews/components/InterviewsList.tsx`, 759 lines) takes a `scope` (`all` or `{ jobId }`), which only decides the Job column, the filter set and the summary tabs source. Split along ADR-003 layers: column and tab definitions in `domain/`, filter state in a controller hook, presentational rows in `components/`.

### 4.6 Scorecard

Header (compact): candidate (link), job title (link, opens the origin's job), round, date, time and explicit zone, interviewer, status, save status, Save and close, and Start or Resume video interview for video rounds only. One primary button per view: Save and close during the interview; "Submit scorecard" is the primary on the Review tab.

Progress: `Evidence assessed > Round 1 > Round 2 > Round 3`, informational, never implying advancement.

Tabs: **Interview guide | Meeting notes | Review and submit**.

- Interview guide, wide desktop, three zones: left competency list (name, weight, completion, evidence gap, questions left); centre current competency with a concise evidence summary and "View supporting evidence" (provenance, strength, limits, source label not the URL), question n of m, "What a strong / weak answer shows" collapsible, question outcome (Asked and answered / Not asked / Not answered), observation notes, **competency** rating (Not shown / Partly shown / Clearly shown / Strongly shown), Previous / Next; right sticky summary: questions covered, competencies rated, remaining work, score preview collapsed (with "View score impact"), supporting tools (Add live task, Upload transcript, Scoring guide, Audit history), "Review scorecard".
- "What each answer does" is contextual help next to the rating controls; the "Not shown" consequence (lowers evidence, needs a note) is visible before commit, as text beside the control, not only in a tooltip.
- Meeting notes: manual summary, transcript upload (formats, privacy text, redaction, limits), AI analysis proposals in the preview-confirm card. Live task appears as "+ Add live task", with no empty reserved panel. Audit trail is a compact expandable.
- Review and submit: candidate and job, round, competencies assessed, questions covered and unasked, observations, evidence impact (current vs proposed backed score with `ScoreWithUncertainty`), remaining gaps, warnings, recommendation (existing options), a plain statement of what submitting does ("Saves this round's scorecard and updates the evidence. Nothing is advanced, rejected, scheduled or sent."), links to edit a competency, existing confirmation card. After submitting: next actions including "Back to <origin>".
- Laptop, tablet and mobile: single column with tabs Interview guide | My questions | Notes | Review; the competency picker is a dropdown or stepper.

Question model (proposal, needs the owner, see questions 1 to 5 in 5.2): cards labelled "Credalent suggested" (violet AI marker only) and "Interviewer question"; "+ Add follow-up question", "+ Ask my own question", "Suggest another question"; "Add your question" dialog (Question, Related competency, Expected answer or guidance optional, "Save to my question library", Cancel, Add question).

### 4.7 Typed, allowlisted navigation context (`from`)

**Goal:** a scorecard or live page knows where it was opened from, can return there, and never trusts a raw URL or carries a person's data.

**Schema** (zod, in `features/interviews/domain/origin.ts`; discriminated union on `kind`; `.strict()` so unknown keys fail):

```ts
const id = z.string().uuid(); // opaque ids only
export const Origin = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('job-interviews'), jobId: id, tab: z.enum(TABS).optional() }),
    z.object({
      kind: z.literal('calendar'),
      week: z.iso.date().optional(),
      view: z.enum(['week', 'day', 'list']).optional(),
      job: id.optional(),
      interviewer: id.optional(),
      round: z.number().int().min(1).max(9).optional(),
      status: z.enum(STATUSES).optional(),
    }),
    z.object({
      kind: z.literal('list'),
      tab: z.enum(TABS).optional(),
      job: id.optional(),
      interviewer: id.optional(),
      round: z.number().int().min(1).max(9).optional(),
      status: z.enum(STATUSES).optional(),
    }),
    z.object({ kind: z.literal('candidate'), personId: id }),
    z.object({ kind: z.literal('live') }), // only inside the live round trip, wraps another origin
  ])
  .strict();
```

The `live` kind never stands alone: the live page carries `from` = the original origin plus the route itself tells it is live, so the loop in scenario F is: scorecard(from X) to live(from X) to scorecard(from X) to X.

**Never in it:** candidate names, search text, free text, emails, scores, any raw URL or path. Candidate search and the Jobs switcher query stay in component state.

**Transport.** One query param on the scorecard and live URLs: `?from=<token>`. Two options were weighed (D3): (a) **id-only compact token**, base64url of the validated JSON, unsigned, re-authorised on every use; (b) HMAC-signed token. Proposal: (a), because everything inside is an opaque id or an enum and the server re-checks access to each id on every request, so a forged or edited token can at worst pick another origin the member may already open. Signing adds a key and rotation for no confidentiality gain. If the owner wants tamper evidence, (b) adds a signature segment with the same parser.

**Per tab, not shared:** the param lives in the URL, so each tab has its own; nothing in `localStorage`, `sessionStorage` or cookies. A refresh and a copied link keep it. Browser Back works as normal.

**Server re-authorisation on each use.** The scorecard layout (`app/(recruiter)/app/interviews/[interviewId]/layout.tsx`) parses `from`, then resolves it to a `ResolvedOrigin` through one server function `resolveOrigin(from, member)`:

- `job-interviews{jobId}`: the member must see the job (same check as the job layout) and the interview must belong to that job; the resolved label is the job title.
- `calendar` / `list`: always allowed; each filter id is dropped if the member cannot see it (job, interviewer); the dates are clamped.
- `candidate{personId}`: the member must see the person and the interview must belong to one of their applications.
- Anything else, bad shape, too long (cap 512 bytes), unknown keys: ignored, not an error.

**Fallback rules** (the resolver never throws; it returns a destination):

1. Valid and still authorised: use it; the label and href come from the server, not the URL.
2. Job removed, closed, or access revoked: fall back to the interview's own job Interviews tab if the member can see the job; else the global Interviews list; show a one-line note "The job you came from is no longer available." (status text, not an error page).
3. No `from` (email, direct link, bookmark): show a summary strip (job, candidate, round, date and zone) and use rule 2's fallback on exit.
4. The interview itself 404s exactly as today (the layout check is unchanged and runs first).

**Where it is built:** the link builders (`scorecardHref`, `domain/interviews.ts:202`, and the `live` href) take an optional `Origin` and are the only code that appends `from`. One `useOrigin()` controller hook reads the resolved origin passed from the server component and exposes `{ crumbs, backHref, backLabel, activeNav }`; `Scorecard.tsx:196,286`, `useScorecardController.ts:128` and `LiveInterview.tsx:105` use it instead of the constant. `activeScreen` gains an optional override from `activeNav`. All six entry points of In-1 to In-7 are updated in one change. Emails keep their plain link (In-6); the fallback rule covers them.

**Tests (lowest layer):** unit tests on the schema (rejects extra keys, names, URLs, oversize); integration tests on `resolveOrigin` with a revoked grant and a removed job (SAFETY: mutation check, remove the access check, the test must fail); one Playwright journey for scenario A (job tab to scorecard to Save and close back to the same tab).

## 5. Decisions and open questions

### 5.1 Design decisions (proposed)

| ID  | Decision                                                                                                                                                                                             | Reason                                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| D1  | Keep Jobs, Interviews and Candidates in the sidebar with distinct jobs: job workspace, cross-job daily work, person profile                                                                          | They answer different questions (section 4.1); removing one forces recruiters to filter a mixed list            |
| D2  | Keep one scorecard route under `/app/interviews/[id]`; add the typed origin rather than a second route under the job                                                                                 | Emails, ranking, pack and tests all link to it; a duplicate route means two layouts and two authorisation paths |
| D3  | Origin is an id-only, allowlisted, zod-validated, unsigned token, re-authorised per request; no storage                                                                                              | Nothing sensitive inside; the server is the control (AGENTS.md 1.3); no key management                          |
| D4  | Never put names or search text in the URL; search is component state                                                                                                                                 | AGENTS.md 1.2                                                                                                   |
| D5  | Sidebar highlight follows the origin (Jobs inside a job flow)                                                                                                                                        | The recruiter's mental location is the job                                                                      |
| D6  | One list component for global and per-job; scope decides columns and filters                                                                                                                         | Removes the divergence behind the P0-4 confusion and the `showJob` flag                                         |
| D7  | Job switcher keeps the equivalent step and explains fallbacks                                                                                                                                        | Avoids a trip to the list; matches the six-step model                                                           |
| D8  | Score preview collapsed while interviewing; "View score impact" opens it; full effect on the Review tab                                                                                              | Reduces anchoring (rule 1.5); the interviewer rates on evidence in the room                                     |
| D9  | Rating stays per competency (Not shown, Partly shown, Clearly shown, Strongly shown); the per-question outcome (asked and answered, not asked, not answered) is separate and does not feed the score | The scoring model and evals are built on competency ratings; changing it is a domain change                     |
| D10 | Review and submit is its own tab with a plain-language statement of what submit does                                                                                                                 | The existing confirmation card stays; this shows consequences before it                                         |
| D11 | Meeting notes tab holds summary, transcript and AI proposals; live task is added on demand                                                                                                           | Removes empty reserved panels from the main flow                                                                |
| D12 | Three-zone layout on wide desktop, single-column tabs below                                                                                                                                          | One competency in view at a time; the list gives progress                                                       |
| D13 | Artboards mark every proposal and every question-model item "Proposal"                                                                                                                               | They are not built; the owner decides                                                                           |

### 5.2 Questions for the owner

1. **Per-question follow-ups (D14).** Today follow-ups come from the generated guide (AIV-P2-152). Is an interviewer-added follow-up stored on the scorecard (a domain and migration change, audited) or only a note?
2. **Custom questions (D15).** "Ask my own question" adds a question with a related competency. Stored on the interview only, or also offered later? Does it appear in the decision pack?
3. **Question library (D16).** "Save to my question library" is a new per-member store (a table with RLS, delete on erasure rules, sharing across the workspace or private). Build now, or draw it and defer to a ticket?
4. **"Suggest another question" (D17).** An AI call through `@credalent/ai` with the competency and evidence gap as input; needs a prompt version and an eval case (AGENTS.md 3.12). Approve as a separate ticket?
5. **Per-question outcome (D18).** Should "Not asked" questions lower or flag anything, or only appear in Review as coverage? Proposal: coverage only, never a score effect.
6. **Origin token (D3).** Unsigned id-only (proposed) or HMAC-signed?
7. **Job card metrics (D19).** "Awaiting review" and "Shortlisted" need a definition and a source; confirm which contract fields count, or leave them off until defined.
8. **Scorecard under a job (D2).** Confirm the URL stays `/app/interviews/[id]`.
9. **Global filter by interviewer (D20).** An interviewer role sees only their own interviews; show the Interviewer filter to them as fixed, or hide it?
10. **Calendar link from a job (D21).** Land on the global calendar with the job filter applied (proposed) or open an embedded calendar in the job tab?
11. **Auto-save while rating (D22).** Keep the current autosave and add nothing; confirm no "draft" label change is wanted.

## 6. Build order (for later tickets, not this PR)

1. Origin schema, resolver, `useOrigin`, link builders and the six entry points (fixes P0-1, P1-5, P1-6, P1-10, P1-11).
2. One list component and job-scope summary tabs (P0-4, P2-14, P2-15), job link and clear filters.
3. Job row metrics and job switcher (P1-7, P1-8).
4. Scorecard layout: tabs, three zones, collapsed score preview, contextual rating help (P0-2, P0-3, P1-12).
5. Review and submit, Meeting notes tab.
6. Question model (after owner decisions 1 to 5).
