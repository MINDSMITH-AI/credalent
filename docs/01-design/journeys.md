# User journeys J0–J7

Each journey is a board "Journey" value, an epic group, and (from J1 on) a Playwright journey spec in `tests/e2e`. A journey step turns green when its screen's Gherkin scenarios pass end to end.

## J0 Platform foundation

Not user-visible. Repository rules, toolchain, migrations, CI, Azure dev environment, sign-in, workspaces with row-level security, audit log, outbox and worker, uploads, email, the design system package, AI platform and eval harness, synthetic seed.

## J1 Workspace and first job (recruiter)

1. Create a workspace (name, any email, company if there is one, in-house team or agency, what they hire for most; email and password or one-time code, Google or Microsoft) → lands on Add a job. A solo recruiter gets a one-member workspace ([ADR-009](../adr/ADR-009-identity-and-account-model.md)).
2. Sign in (email, Google or Microsoft; company SSO per workspace later) → My desk. A person in several workspaces switches between them in the app shell.
3. Add a job: the job type (sets which evidence counts; it follows the title until the recruiter picks one), title, description, team or client (agencies), location, hiring owner → **Draft competencies**: Credalent drafts those the description states (weight in steps of 5, level 1–5, mandatory/desirable, evidence expected) and suggests what it leaves out, each with its reason behind "Why suggested?". The drafted ones start in the scoring guide and the suggestions start out of it: keep, edit or remove each drafted one and add the suggestions that apply; a tick, removal or new row keeps the weights at 100% (AIV-P1-289), while a typed weight changes only its row and **Balance the others** previews the rest (AIV-P1-482). "Done" checks a row; switching industry keeps what the recruiter added, with Undo. The job fields then collapse to one line, and "Save job and scoring guide" appears. **Copy competencies from an earlier job** copies an earlier job's competencies, and nothing else of it, into the draft, asking first when it would replace rows already there. A half-made job is kept in the tab through a refresh, and a link away asks "Leave without saving?" (AIV-P1-481).
4. Save as the job's rubric (weights total 100%; one job per save) → the page moves to the job's scoring guide, which says "Job saved" once (AIV-P1-481), and the recruiter approves it (version 1), or chooses to send it to the hiring owner first ([ADR-014](../adr/ADR-014-recruiters-approve-rubrics.md)). Editing a weight creates a new version that needs approval; rankings do not change until it is approved. While outbound email is off (the pilot, AIV-P1-212), an admin adds the hiring owner or an interviewer from Settings, Members by creating an invitation and copying its single-use link to send themselves; "Make a new link" replaces a lost one (AIV-P1-205).
5. The job lists itself on the candidate site once its guide is approved (weights, client name and scores stay hidden); the apply-link icon in the job header hides it from candidates or shows it again.

## J2 Evidence and ranking (recruiter, candidate)

1. Inbox: applications from several sources are merged into one person per candidate, with what their CV mentions of the job's must-haves (a claim, not a score) and flags such as "applied to 5 roles" or "already submitted". "Assess fully" (a row, the selection or "Assess all N") previews who is picked and starts their assessment only on Confirm (AIV-P2-161). Nobody is rejected.
   An assessed person still waiting in the Inbox shows the stored first pass (must-haves backed, what it rests on) and a suggested next step.
   An arrival (team upload, sheet import, careers page) has its CV read and nothing else (AIV-P2-160): repository, link and profile addresses are kept, not read, and nothing is mapped or scored, also when a guide is approved later. Choosing for interview and requesting evidence wait for the assessment: on an unassessed person they open the "Assess fully" preview and say why.
2. Assess fully (from the Inbox, the ranking's "Not assessed yet" list or a profile; the preview says repositories and links are read, evidence is scored and nothing is sent): evidence from the CV, repositories, documents and shipped products is collected, each piece with provenance and strength, and scored per competency against the rubric.
3. Ranked candidates (R-Ranking 5.1): "Who is ahead, and how sure are we?" with its figures and their basis; each candidate's backed score with its claim range, "meets N of M" and the cited reason; the full table with confidence, missing critical evidence and next action; the "Who is ahead at each stage" chart.
4. Candidate evidence profile: why they rank there, backed versus needed per competency, competency-by-competency evidence with highlights and limits, needs live verification, interview history, across roles.
   "Practical facts" (AIV-P2-163): the application's salary expectation (a month), notice period, right to work, location and shifts, each with who gave it, and the salary against the job's band in words ("Within the band", "Above the band", "Not comparable"). Admins and recruiters add or edit them; hiring owners and interviewers on the job read them. Not checked by Credalent and never part of the score, the ranking or the AI.
5. Compare the candidates ticked on the ranking (2 to 10) side by side, with the trade-offs.
6. Request evidence (single or bulk, always previewed, auto follow-up after 2 days, at most twice) → candidate upload page (two minutes; "I cannot share this" is allowed and costs nothing) → assessment updates. While outbound email is off (the pilot, AIV-P1-212), the single request's preview creates it and shows the upload-page link and message once, to copy and send from the recruiter's own email; Credalent sends and chases nothing (AIV-P1-204). A link-sent request is followed up like an emailed one when the candidate has an email on file and sending is on (at most two reminders, then Quiet), and goes Quiet on the same schedule when not (AIV-P2-163). One status chip (Draft, Sent by email, Sent by link, Opened, Answered, Quiet, Expired, Not delivered, Closed; an icon and a word) shows the request on the profile, Job Evidence, Results and the Inbox; an expired link offers "Make a new link" on the profile, a request not delivered "Send again" on My desk.
   In the preview the recruiter may reword each claim or ask the upload page shows, and add up to 15 questions of her own (short or long answer, choices, a number, yes or no, a file, a link) and a work sample for one competency of the approved scoring guide (15, 30 or 45 minutes, its AI-use policy), each saved on the draft, nothing sent until the confirm (AIV-P2-163). The candidate answers them on the same page (a work sample's "I cannot do this" costs nothing); the profile shows the answers under "You told us", not checked by Credalent and never part of the score.

## J3 Interviews and decisions (recruiter, interviewer, hiring owner, client)

1. Interviews (AIV-P1-311): what is next, scorecards due and people to schedule, over the week as a calendar (Day, Week, Month) or the list with competencies to investigate (`?show=week&date=2026-11-16`, nothing else in the address; a phone opens on the list). Choosing an interview fills "Selected" beside it: its match, time, interviewers, what to test, "Join", its guide or scorecard, and the list's other actions. "Find a time" under "To schedule" offers up to three times with no other interview in Credalent; a suggested time, an empty time, "Schedule interview" and dragging all open the same dialog, and nothing is booked until it is saved. Nothing is removed: done and cancelled interviews stay, one held without a booked time has its own group, and a weekend or late interview brings its day and hour. A booked interview that has not started has "Reschedule" (AIV-P1-310): the same dialog, the round moves together, the audit log keeps the old time, and the candidate is told only by the invitation step. The recruiter can also offer one to three times for the candidate to choose from (AIV-P1-312): a preview, then a signed link by email, or to copy where email is off. The candidate books one at `/pick/[token]` with no account, and My desk says so.
2. Scorecard: evidence-linked questions per gap, rating (Not shown → Strongly shown) with a live preview of the backed-score change, notes, recommendation; submit is logged.
3. Decision pack: what the role needs, per candidate strengths, risks and Round 1 finding, Credalent's recommendation; the recruiter records Advance, Hold or Do not advance, and the hiring owner reviews the decided pack the recruiter shares (AIV-P1-217, AIV-P1-218), or reads the results in the email the recruiter previews and sends (AIV-P1-306; where email is off, the recruiter copies the same report). No candidate is contacted.
4. Client view of the shortlist (signed link): Interview, Hold or Pass with optional feedback, sent to the recruiter.

## J4 Recruiter desk and insight

1. My desk: waiting on you (oldest first), waiting on others (Credalent chases), jobs by pace, monthly target with observed and projected values.
2. Candidates across all jobs, one row per person.
3. Earlier candidates (Candidates, "All people", filtered to Saved for later, Applied directly or Hired). On a job with an approved scoring guide, Ranking's "Add from your candidates" checks them against it and lists them by backed score, with their cited evidence; the recruiter adds the ones the team uploaded (AIV-P2-156) and invites those who applied themselves (AIV-P2-023), each after a preview.
4. Value dashboard: interviews per completed hire (north star), supporting metrics, each with its basis and next step; "not yet available" until a hire completes.
5. Credalent assistant on every page: page-aware suggestions, answers cite evidence, any change is a preview awaiting confirmation.

## J5 Candidate site

Home → jobs at `/jobs` (each shows what it needs; reading needs no account) → job detail (competencies and levels, how you will be judged) → sign in or create a free account, which applying needs (AIV-P3-016) → apply (about you, CV, links to work for the two heaviest competencies, consent) → my applications (stages, evidence requests). Free CV check against one job at a time.

## J6 Candidate Plus

Plans → create account and pay (AED 49 a month) → claim portfolio address (taken-name suggestions) → public portfolio (labels for how each piece was checked) → CV tailored per job (every change shown, nothing invented) → gap report → interview preparation → jobs ranked by fit. Paying never changes recruiter ranking.

## J7 Website and launch

Marketing site (how it works, roles covered, why trust it, the one number to judge us on), SEO, Arabic right-to-left, launch gate.
