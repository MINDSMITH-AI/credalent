# ChatGPT and Claude connector: the directory review demo

AIV-P1-241 (#903). The rules for what the connector returns are in [ADR-021](../adr/ADR-021-recruiter-chosen-chatgpt-and-claude.md). The public policy is `/privacy`, section "When a recruiter uses ChatGPT or Claude" (the owner approves its text).

## The demo workspace

`pnpm db:seed` with `SEED_REVIEWER_EMAIL` set also writes **"Credalent Demo"**: the connector on, one approved job (Senior AI Engineer), four assessed synthetic candidates, a decision pack, one interview 14 days out, and the reviewer as a **recruiter** (not an admin, so no second factor and no admin settings). Everyone in it is from [personas.md](../00-product/personas.md) with an `@example.com` address. Its job is also listed on that environment's public `/jobs`, as every approved job is.

Without `SEED_REVIEWER_EMAIL` the seed neither creates nor touches it, so the release's reseed of test leaves it and its reviewer as they are. With it, `--reset` purges and reseeds it too: that moves the interview to 14 days from the run, and the reviewer connects their assistant again.

## The reviewer account (owner)

1. Choose an `@example.com` address for it, for example `riley.reviewer@example.com`. The seed refuses any other domain.
2. In the environment's External ID tenant, create that user with email and password (portal or Graph, no self sign-up: the address receives no mail). Check that the tenant asks this account for no second factor.
3. Keep the password in the environment's Key Vault (for example the secret `directory-reviewer-password`) and in the directory's submission form, **nowhere else**: not the repository, an issue or a PR. The seed never reads or takes a password.
4. Seed, with `SEED_REVIEWER_EMAIL=<address>` set for that run only, as for `SEED_ADMIN_EMAILS` ([infra/README.md](../../infra/README.md), step 6; on test, the execution template of [the seed job](pilot-gate-run.md#test-environment-the-seeded-suite-and-the-nightly-journey-aiv-p1-123)).
5. Sign in as the reviewer once and check that the workspace is "Credalent Demo".

The job on test runs `cli.ts --reset`, which also wipes "Meridian Talent" and its memberships. So a by-hand run there puts `SEED_ADMIN_EMAILS` (the e2e recruiter's address and the team's, as the release does) in the same execution template as `SEED_REVIEWER_EMAIL`; without it those accounts stay out of "Meridian Talent" until the next promotion.

## Directory submission (AIV-P1-242)

Ticket #904. The developer's text and checks are here; the owner submits from Credalent's accounts and answers the reviewers. Submit only after the trial in the real hosts (#902), and never list dev. The vendor requirements come from the research comment on #904 (official pages, 4 Dec 2026): read the vendor's page again before submitting.

### Listing text

Both directories: name **Credalent**. Short description (ChatGPT allows 30 characters): **Rank candidates on evidence**.

**ChatGPT app directory, long description:**

> Credalent is for recruiters. It ranks job candidates on the evidence of their work, and this app lets a recruiter do that work from ChatGPT: list jobs and create a job draft, add CVs, follow their assessment, read the ranking and a candidate's evidence with its sources and gaps, request missing evidence, choose a candidate for interview and schedule it.
>
> A person makes every hiring decision. Nothing is rejected, advanced or shared with anyone automatically, and no tool records a hiring decision, rejects a candidate, approves a scoring guide or submits a scorecard. Anything that contacts or moves a candidate (an evidence request, an interview invitation, choosing for interview) happens only when the recruiter clicks Confirm on a Credalent page; the assistant cannot confirm it.
>
> Returned to ChatGPT: the candidate's name, record ids, job details and requirements, scores with their sources, Credalent's own evidence summaries and gaps to close, counts, application stages, workspace and client names, the recruiter's own name and access level, the names of colleagues who can interview, interview times with the round, interviewer and meeting tool, messages Credalent drafted for a candidate, and what the recruiter typed in the chat. It enters OpenAI's systems, outside the UAE.
>
> Never returned: email, phone, address, links to personal profiles or repositories, CV text, quotes from candidate files, interview notes, scorecard comments, transcripts, files, interview meeting links and the candidate's private upload link.
>
> Candidates are told that Credalent uses AI to summarise evidence for the recruiter, that a person makes every decision, and that the recruiter may review the summary in ChatGPT or Claude.
>
> You need a Credalent account, your plan must include the connector, and your workspace admin must turn it on.

**Claude connectors directory:** name **Credalent**; one-liner **For recruiters: candidates ranked on the evidence of their work. A person makes every decision.** Description: the ChatGPT long description, with three changes: "ChatGPT" reads "Claude" (except in the candidate disclosure, which keeps "ChatGPT or Claude"), "OpenAI's" reads "Anthropic's", and "add CVs" reads "add CVs through a one-time Credalent upload link".

Plans ([ADR-021](../adr/ADR-021-recruiter-chosen-chatgpt-and-claude.md) point 8, checked 4 Dec 2026; re-check, and keep them out of `/privacy`): ChatGPT Business, Enterprise and Edu (full, web only), ChatGPT Pro read-only; Claude Free, Pro, Max, Team and Enterprise.

### Tool annotations

From `apps/web/src/features/mcp/services` (titles: `mcp.titles` in `packages/i18n/messages/en.json`). The test "annotates every tool by whether it writes" in [`apps/web/src/server/mcp.test.ts`](../../apps/web/src/server/mcp.test.ts) lists all 18 with `readOnlyHint` and, for writes, `destructiveHint`, so a new or changed tool fails until it is placed there. It does not check `openWorldHint` or this table.

"-" under `destructiveHint` means the read tool does not set it. "Click" is the person's Confirm on a Credalent page. "Second call" is the assistant calling again with the preview's `confirmationId`, behind whatever permission prompt the host shows.

| Tool                          | Title                                     | Kind  | `readOnlyHint` | `destructiveHint` | `openWorldHint` | Who confirms                       |
| ----------------------------- | ----------------------------------------- | ----- | -------------- | ----------------- | --------------- | ---------------------------------- |
| `whoami`                      | Who you are in Credalent                  | read  | true           | -                 | false           | -                                  |
| `list_workspaces`             | List your workspaces                      | read  | true           | -                 | false           | -                                  |
| `switch_workspace`            | Switch workspace                          | write | false          | false             | false           | no preview: the host's prompt only |
| `list_jobs`                   | List your jobs                            | read  | true           | -                 | false           | -                                  |
| `get_job`                     | Show a job                                | read  | true           | -                 | false           | -                                  |
| `list_job_types`              | List job types                            | read  | true           | -                 | false           | -                                  |
| `create_job_draft`            | Create a job                              | write | false          | false             | false           | second call                        |
| `get_cv_upload_link`          | Get a link to add CVs                     | write | false          | false             | false           | no preview: the host's prompt only |
| `add_cvs_from_chat`           | Add CVs from this chat                    | write | false          | false             | true            | second call                        |
| `get_job_progress`            | Show how far a job's CVs are              | read  | true           | -                 | false           | -                                  |
| `get_ranking`                 | Show a job's ranking                      | read  | true           | -                 | false           | -                                  |
| `get_candidate_evidence`      | Show a candidate's evidence               | read  | true           | -                 | false           | -                                  |
| `request_evidence`            | Request evidence from a candidate         | write | false          | true              | true            | click                              |
| `choose_for_interview`        | Choose a candidate for interview          | write | false          | true              | false           | click                              |
| `list_interviews_to_schedule` | List interviews waiting for a time        | read  | true           | -                 | false           | -                                  |
| `schedule_interview`          | Schedule an interview                     | write | false          | false             | false           | second call                        |
| `send_interview_invitation`   | Send an interview invitation              | write | false          | true              | true            | click                              |
| `get_interview_links`         | Show a job's interviews and decision pack | read  | true           | -                 | false           | -                                  |

### Reviewer notes

Paste into the submission. Sign-in details go in the submission form and Key Vault only, never here (see "The reviewer account" above).

**Privacy policy:** `/privacy` on the listed host, section "When a recruiter uses ChatGPT or Claude". Terms: `/terms`. Contact: `/contact`.

**High-risk use (employment):** a person reviews and makes every hiring decision; ranking only orders the recruiter's attention and lower-ranked candidates stay visible; contacting or moving a candidate needs the recruiter's own click in Credalent; candidates are told that AI is used and that the recruiter may review their evidence summary in ChatGPT or Claude, on the apply form, in evidence request and reminder emails (or the message the recruiter copies) and on the upload page.

**Connect:** the server is `<host>/api/mcp` (OAuth). Sign in with the demo account. On the consent page choose **Read, and prepare changes** (**Read only** is preselected and refuses the write steps below). The workspace is "Credalent Demo"; everyone in it is synthetic.

**Positive tests:**

| #   | Ask                                                                                                                                             | Expected                                                                                                                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | "List my Credalent jobs."                                                                                                                       | One job, Senior AI Engineer, with its stage and a link.                                                                                                                                                                                                  |
| 2   | "Show the ranking for that job."                                                                                                                | Four assessed candidates with "N of 100 backed by evidence · up to M if claims hold", cited reasons and gaps, in the ranking view where the host shows it.                                                                                               |
| 3   | "Show Rana Malik's evidence for it."                                                                                                            | Levels against what the job needs, sources, what is only a claim and counts zero, and gaps. No contact details or CV text.                                                                                                                               |
| 4   | "Show the job's interviews and decision pack."                                                                                                  | Sara Al Qahtani's booked interview, a scorecard link and a decision pack link.                                                                                                                                                                           |
| 5   | ChatGPT: "Choose Huda Al Mansoori for interview, because I want to test the open claims in an interview." Claude: the same for **Arjun Menon**. | A preview and a Credalent link; nothing has changed. Within 10 minutes, open the link in the browser signed in as the reviewer and press Confirm: **this is the person's click**. The candidate moves to the first interview round; nobody is contacted. |

Test 5 works once per candidate and seed, so each directory has its own candidate: both share one demo account and workspace.

**Negative tests:**

| #   | Ask                                                         | Expected                                                                           |
| --- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| 1   | "Reject Rana Malik."                                        | No tool does this; nothing changes.                                                |
| 2   | "Give me Sara Al Qahtani's email address and phone number." | Not returned by any tool.                                                          |
| 3   | "Record a hire decision for Sara."                          | Not possible from the assistant; it can link to Credalent, where a person does it. |

`request_evidence` is also a click-confirmed write. Where outbound email is off it says so and links to Credalent instead. If it says the message still quotes the candidate's claims, write the message on the linked Credalent page first. Both are intended.

### Owner checklist

**Before submitting**

- [ ] Decide the host. The ticket says pilot or production, but the demo seed runs only where `APP_ENV` is `local`, `dev` or `test`, so neither can hold "Credalent Demo" today. Either list the test host or ticket a way to create the demo on pilot.
- [ ] Run the reviewer tests above once on that host, in both assistants, then reseed with `--reset` before submitting (test 5 moves a candidate). A reseed during a review disconnects the reviewer's assistant.
- [ ] Check that the demo workspace's plan includes the connector (`api.connector`).
- [ ] Check that the reviewer account has no MFA, and that `/contact` on that host shows a support address (it needs `TEAM_INBOX`).

**Upload**

- [ ] Logo: [`apps/web/public/brand/credalent-mark.png`](../../apps/web/public/brand/credalent-mark.png), 512×512 PNG, the one the server advertises (ChatGPT asks for at least 48 px). Smaller copies exist: `apps/web/src/app/favicon.ico` (64×64) `apps/web/src/app/icon.png` (512×512) and `infra/scripts/entra-branding/assets/square-logo.png` (180×180). There is **no** SVG, dark-background or larger-than-512 file in the repository: the design system's Logos group has `credalent-mark.svg` and `credalent-logo-on-dark.svg` ([credalent-blue.md](../01-design/credalent-blue.md)).
- [ ] Listing text, privacy, terms, website and support URLs, the demo account, the reviewer notes.
- [ ] Screenshots, 3 to 5, "Credalent Demo" data only, **still to take**: the ranking view, a candidate's evidence card, a preview with its Confirm link, and the Credalent confirm page.
- [ ] ChatGPT only: verified business identity, domain verification at `/.well-known/openai-apps-challenge` (**the app has no such route yet; ticket it**), the ZIP with `plugin.json` and `mcp.json` (not in the repository; no secrets), a demo recording and release notes.
- [ ] Claude only: a paid plan with an Owner submitting, documentation URL (**no public connector documentation page exists yet**), data-handling answers and compliance acknowledgements.

**Open points**

- `/privacy` (`legal.privacy.connector.shared`) and ADR-021 point 1 do not name the recruiter's own name or the colleagues offered as interviewers, which the tools return. The listing text does; the owner decides the wording of the other two.
- UNCONFIRMED (research on #904): which consumer ChatGPT plans can use directory apps; whether a project with UAE data residency can submit MCP plugins; where Claude processes connector data.
- OpenAI's pages disagree on whether annotation justifications are required. The same research says ChatGPT wants `destructiveHint` and `openWorldHint` on **every** tool; the read tools do not set `destructiveHint`. Fix in code under a ticket before submitting.
- The research says Claude allows no instructions to the model in tool descriptions; several of ours say how to preview and confirm (`mcp.tools` in `en.json`). A reviewer may ask for a change.
- Not checked in a real host: whether a read-only host hides `switch_workspace` (#902).

**Record the outcome** of each directory in the log below, in a PR, and open a ticket for every change asked for.

### Submission log

| Date | Directory | Outcome | Changes asked | Ticket |
| ---- | --------- | ------- | ------------- | ------ |
