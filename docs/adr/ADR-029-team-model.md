# ADR-029: The team model: operator roles, one Owner per company, groups and a second person's OK

- **Status:** Accepted, 26 Dec 2026. Decider: the owner, who ordered epic AIV-P2-E12 built on his four assumptions and on the answers proposed in AIV-P2-197 ("decide", 26 Dec 2026); each answer below can still be changed by him, and a changed answer is copied to the affected tickets before they are built.
- **Ticket:** AIV-P2-197 (#1947), epic AIV-P2-E12 (#1927)
- **Amends:** [ADR-012](ADR-012-operator-console.md) points 1, 2, 5, 6 and 7 (who is an operator, and the member facts an operator may read); [ADR-005](ADR-005-workspace-tenancy.md) point 6 and [ADR-009](ADR-009-identity-and-account-model.md) (the `owner` workspace role, and groups)

## Context

Every operator can do everything and is added by editing a secret. A company has no accountable owner, its members are added one at a time, and removing someone does not move their work. The owner's design of 26 Dec 2026 (artboards `A-Roles`, `A-Team`, `R-Roles`, `R-Team`, `R-Groups`) gives each person a role with only its part of the work.

## Decision

1. **Operators are kept in the database with one role each.** Table `ops.operator`: lower-case email, the identity user id once known, role, paused, last day, and the time a second factor was last proven on a console sign-in. It is platform data with no workspace (`GLOBAL_TABLES`). It holds employees' emails, never a candidate's or a customer's; the email never goes to a log or an audit value (the audit log names an operator by opaque id).
2. **`PLATFORM_OPERATOR_EMAILS` stays as the first owners and the way back in.** Each listed email is an Owner whatever the table says, and cannot be paused, demoted, given a last day or removed from the console. The row such an Owner gets at sign-in holds their sign-in facts for the team list and gives no access by itself: an email taken off the list is no operator from the next request. Unset, empty or invalid still means nobody is an operator, even with rows in the table (ADR-012 point 2).
3. **The role is read on every request** and is never cached in the session. A paused or removed operator, or one whose last day has passed, gets 403. The last day is a UTC calendar day: access works through that day and stops at 00:00 UTC the next. An Owner has no last day.
4. **Always two active Owners.** A change that would leave fewer than two Owners who are not paused is refused, under a row lock. Owners named in configuration count.
5. **Every operator needs two-step sign-in**, as `platformOperator()` enforces today (ADR-012 point 10). No grace period.
6. **The operator role table.** "Yes" is allowed alone; "2" is allowed only when a second person agrees (point 8); "–" is refused on the server. One permission map in `modules/ops/src/domain` is the only copy in code; the roles page is generated from it.

   | Action                                | Owner | Admin | Sales | Marketing | Support | Quality | View only |
   | ------------------------------------- | ----- | ----- | ----- | --------- | ------- | ------- | --------- |
   | Open the console home                 | Yes   | Yes   | Yes   | Yes       | Yes     | Yes     | Yes       |
   | See workspaces and usage              | Yes   | Yes   | Yes   | –         | Yes     | Yes     | Yes       |
   | Set up a new workspace, start a trial | Yes   | Yes   | Yes   | –         | –       | –       | –         |
   | Approve a new workspace               | Yes   | Yes   | –     | –         | –       | –       | –         |
   | Change an AI limit                    | Yes   | Yes   | –     | –         | –       | –       | –         |
   | Suspend a workspace                   | 2     | 2     | –     | –         | –       | –       | –         |
   | Reactivate a workspace                | Yes   | Yes   | –     | –         | –       | –       | –         |
   | Switch approval mode                  | Yes   | Yes   | –     | –         | –       | –       | –         |
   | Moderate job listings                 | Yes   | Yes   | –     | –         | –       | –       | –         |
   | Answer job requests from the website  | Yes   | Yes   | Yes   | –         | –       | –       | –         |

| Answer website role requests | Yes | Yes | Yes | – | – | – | – |
| Write news for users | Yes | Yes | – | Yes | – | – | – |
| Send news to more than 500 people | 2 | 2 | – | 2 | – | – | – |
| Send "act now" messages | Yes | Yes | – | – | – | – | – |
| Answer support requests | Yes | Yes | – | – | Yes | – | – |
| Ask to look inside a workspace | Yes | – | – | – | Yes | – | – |
| Read master data | Yes | Yes | – | – | – | Yes | Yes |
| Edit skills and competencies | Yes | – | – | – | – | Yes | – |
| Publish master data | 2 | – | – | – | – | 2 | – |
| Read scoring quality and evaluations | Yes | Yes | – | – | – | Yes | Yes |
| Run the quality check | Yes | Yes | – | – | – | Yes | – |
| See the team and add or remove people | Yes | Yes | – | – | – | – | – |
| Make or remove an owner | 2 | – | – | – | – | – | – |
| Read the audit log | Yes | Yes | – | – | – | Yes | Yes |
| Plans and prices | Yes | – | – | – | – | – | – |
| Change a subscription | Yes | – | – | – | – | – | – |
| Give a company more places | Yes | 2 | – | – | – | – | – |
| Extend a trial | Yes | – | – | – | – | – | – |
| See a company's people, help them sign in | Yes | Yes | – | – | Yes | – | – |
| Change a company's owner | 2 | – | – | – | – | – | – |
| See sales, customers and visits | Yes | Yes | Yes | Yes | – | – | Yes |
| See and enter profit, cash and costs | Yes | – | – | – | – | – | – |

Rows the artboard does not draw, and their answers: the console home is for every role (each sees only the figures its role may read); reading master data and scoring quality is for the roles that work on them plus View only, which "reads numbers"; moderation, approval mode and reactivation are Owner and Admin; subscriptions, plans, prices and trials are the Owner's alone; more places for a company are the Owner's, or an Admin's when a second person agrees (assumption 4); an Admin never invites, changes, pauses, removes or signs out an Owner. Nobody changes their own role or removes themselves. While every master data save is live at once (AIV-P2-136), a save is a publish and needs the publish right; reading the audit log does not show prices to a role without "Plans and prices": those entries say who, what and when only.

7. **What no operator role sees.** A CV, a score, a ranking, evidence, an interview note, a decision, rubric content or any other candidate data (ADR-012 point 7, unchanged). New for AIV-P2-204: an operator whose role allows it may read a company's member names, emails, workspace role and last visit, to help them sign in, each read audited; never a candidate.
8. **A second person's OK.** An action marked "2" is never applied by the person who asked. It needs a request that a different operator, whose role may do the action, agreed to; the request names the exact action and input, is used once, and expires 24 hours after it was asked. Both people are named in the platform audit log. Settled in AIV-P2-200: agreeing applies the change at once, as the person who asked, in one transaction with the agreement; the person who asked must still hold a role that may do it when the other agrees; nobody decides their own request, so a request asked by mistake is refused by a second person or left to expire; the request keeps the asker's reason and, for master data, the saved text, which the audit entries of the request never repeat.
9. **The company role table.** A workspace gets an `owner` role next to `admin`, `recruiter`, `hiring_owner` and `interviewer`.

   | Action                           | Owner | Admin | Recruiter                        | Hiring owner | Interviewer |
   | -------------------------------- | ----- | ----- | -------------------------------- | ------------ | ----------- |
   | Create and edit a job            | Yes   | Yes   | Yes                              | –            | –           |
   | Approve the scoring guide        | Yes   | Yes   | Yes                              | Yes          | –           |
   | See every job                    | Yes   | Yes   | Yes, or their group's (point 11) | –            | –           |
   | Add CVs and ask for proof        | Yes   | Yes   | Yes                              | –            | –           |
   | See scores and proof             | Yes   | Yes   | Yes                              | Yes          | Own only    |
   | Fill in a scorecard              | Yes   | Yes   | Yes                              | Yes          | Yes         |
   | Decide who goes forward          | Yes   | Yes   | Yes                              | Yes          | –           |
   | Add and remove people            | Yes   | Yes   | –                                | –            | –           |
   | Branding and privacy             | Yes   | Yes   | –                                | –            | –           |
   | Connect Claude or ChatGPT        | Yes   | Yes   | Yes                              | –            | –           |
   | Plan and payments                | Yes   | –     | –                                | –            | –           |
   | Hand over or close the workspace | Yes   | –     | –                                | –            | –           |

   Two cells differ from the artboard on purpose: recruiters still approve scoring guides ([ADR-014](ADR-014-recruiters-approve-rubrics.md)) and still record decisions (#677). Hiring owners and interviewers stay job-scoped (ADR-005 point 6). An Owner can do everything an Admin can.

10. **One Owner per company, who can hand over to an Admin.** A unique index allows one active `owner` member per workspace. The workspace's creator is its Owner; existing workspaces get their earliest active admin as Owner in a migration. Handing over makes the chosen Admin the Owner and the old Owner an Admin in one transaction, only once that Admin says yes; the old Owner can undo it for 7 days. While the undo is open the new Owner asks nobody else and nobody demotes or removes the old Owner, unless the old Owner gives the undo up. Nobody is invited as Owner, made one by a role change, demoted or removed. Only an operator Owner, with a second person's OK, replaces an Owner who has left (point 6).

    **Rolled out in two releases** ([ADR-004](ADR-004-database-and-migrations.md) point 3: a deploy migrates first and rolls back the image, never the schema, so the image before a migration must run on it). Release 1 (AIV-P2-206, expand) allows the role, adds the index and the hand-over table, and ships every rule above in code, but creates no Owner: a new workspace's creator is still an admin and no data changes. A workspace with no Owner behaves as before the role, and keeps the rule it had: its last active admin cannot stop being one or be removed. Release 2 is merged only once release 1 is live in every environment that holds data (dev, and test and the pilot when they are next promoted): otherwise both migrations would run together there under an image from before the role. It makes each workspace's earliest active admin (`created_at`, then user id) its Owner, one workspace at a time under its own tenant scope, skipping a workspace that already has one; from then a creator is the Owner, and a workspace with no Owner and no active admin gives it to the first admin who joins. A workspace created by the release-1 image while release 2 deploys has an admin and no Owner: the data step is safe to run again, and a later migration repeats it.

11. **Groups narrow what a recruiter sees.** A recruiter in one or more groups sees only those groups' jobs and the candidates on them, one record each; a recruiter in no group sees every job, as today. A grouped recruiter does not see a person who is on no job. Owners and Admins see everything. Groups are a third scope next to the job scope, enforced in the repository filter and in row-level security, never in the UI alone.
12. **Places.** Only the Owner, Admins and Recruiters use a place; hiring owners and interviewers are free. An open invitation counts for the role it invites.
13. **What does not move.** Both layers of workspace isolation ([ADR-005](ADR-005-workspace-tenancy.md)), second factors, and that a person makes every hiring decision (AGENTS.md 1.5). No role, group or operator action ranks, rejects, advances or contacts a candidate.

## The owner's assumptions and answers

| #   | Question                                                        | Answer                                                                    | Date        |
| --- | --------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------- |
| 1   | Who uses a place?                                               | The Owner, Admins and Recruiters; hiring owners and interviewers are free | 26 Dec 2026 |
| 2   | How many Owners per company?                                    | One, who can hand over to an Admin                                        | 26 Dec 2026 |
| 3   | Does every operator need two-step sign-in?                      | Yes                                                                       | 26 Dec 2026 |
| 4   | Who gives a company more places?                                | The operator Owner alone, or an operator Admin with a second person's OK  | 26 Dec 2026 |
| 5   | Who moderates listings, switches approval mode and reactivates? | Owner and Admin                                                           | 26 Dec 2026 |
| 6   | Who changes a subscription and extends a trial?                 | Owner only (places: answer 4)                                             | 26 Dec 2026 |
| 7   | How long does a second person's request stay open?              | 24 hours                                                                  | 26 Dec 2026 |
| 8   | Does a grouped recruiter see a person who is on no job?         | No                                                                        | 26 Dec 2026 |

Answers 1 to 4 are the owner's own assumptions; 5 to 8 are the answers proposed in AIV-P2-197, adopted when he ordered the epic built.

## Settled while building the operator team's screens (AIV-P2-202, AIV-P2-203, 27 Dec 2026)

Each follows from the points above; the owner can change any of them.

1. **What "making or removing an Owner" covers (point 6, marked "2"):** an Owner invitation, a role change to Owner, a role change from Owner, and removing an Owner. Pausing, resuming and signing out an Owner, taking an Owner invitation back, and sending an agreed Owner invitation again while its link is still open, an Owner does alone: each is undone in one step, gives nobody new access, the two-owner rule still holds, and each is audited. An Owner invitation whose 7 days have passed is not sent again by one person: its agreement ran out with its link, so it is asked for again through a second person. An Admin does none of them to an Owner.
2. **Signing out is not changing.** "Sign out everywhere" may be used on oneself and on an Owner named in configuration (by an Owner): it ends sessions and takes no access away.
3. **An invitation** is one single-use link per address, stored as its SHA-256 only, valid 7 days from when it was made or last sent. It is accepted by a session whose verified email is the invited one and whose sign-in proved a second factor (point 5); a Google sign-in counts as it does for the console (ADR-012 point 10). An invitation outlives none of its inviter's access: at acceptance the inviter's row is read under a lock, and the link works only if they could still send that invitation now (on the team, not paused, inside their last day, with a role that may invite that role; for an Owner invitation, still an Owner, as point 8 asks of the person who asked). Removing a person from the console also takes back every invitation they sent that nobody accepted, each audited. An invitation whose inviter may no longer invite shows in the team list as a link that ended, not as waiting, and is got out of in two ways: whoever sends a non-Owner invitation again becomes its inviter (the rules already check that they may invite that role), and inviting the address again replaces it, taken back in the audit log; an Owner invitation whose asker is no longer an Owner is not sent again but asked for again. An invitation whose last day has passed before it was accepted is no longer valid either, and is replaced by a new invitation with a new day. One address holds one pending invitation: an open one is never replaced silently by another on other terms (it is taken back first), and an expired one is taken back, under the rules and in the audit log, by the invitation that replaces it. The accept page says only the role, and only while the link works; another address, a used, expired or taken-back link, and a link whose inviter may no longer invite, all read "This invitation is no longer valid."
4. **Who acts is read from the team, not from the caller.** Every team change reads the acting person's role from their own `ops.operator` row under a lock, in the change's transaction, and applies the team rules there (`modules/ops/src/domain/teamRules.ts`, the only copy). The web layer still checks `platformOperator('<action>')` first.
5. **A request for a second person holds who it is about:** the invited addresses, or the person's team row id. They are employees' own, kept in `ops.approval_request.input` with the rest of the request, shown only to roles that may make an Owner, and never repeated in an audit entry (point 8).
6. **Removing someone hands over their open support requests** to a person who answers support now, in the removal's transaction; with open requests and nobody chosen, the removal is refused. The shared saved answers belong to nobody and need no hand-over. A person moved off Support by a role change keeps the requests they hold until someone passes them on (A-TeamPerson's "Her open requests stay with her" is not promised on the page, because she can no longer answer them).
7. **The role's "can" lists** on the add-people form and a person's page are generated from the permission map; an action that no page or server action checks yet (today: setting up a workspace for a customer, a message to more than 500 people, more places for a company, changing a company's owner) is left out until it is built.
8. **A last day** is set when a person is invited and can be set, changed or cleared from their page, by the roles that manage the team under the same rules as any other change. It is today (UTC) or later. Someone with a last day is not made an Owner until it is cleared.
9. **One lock order.** Every team change, an acceptance included, locks the Owner rows first, then the operator rows it reads, then the invitation; the public accept page's read takes no lock.
10. **"Sign out everywhere" commits before its audit entry.** The rules are asked under the team's locks; the sessions are then ended by identity on its own connection, with no team lock held, and the entry is written after. A failed audit write leaves the sessions ended and says exactly that ("signed out, but the record could not be written"), never that nothing changed.

## Settled while building "Add people" for a company (AIV-P2-209, 27 Dec 2026)

Each follows from the points above; the owner can change any of them.

1. **One send is all or nothing.** Up to 20 addresses with one role and one set of jobs are invited in one transaction: every invitation, its email, and one audit entry each, written last. An address that is not whole, is written twice, or belongs to an active member, a job of another workspace, or too few places refuses the whole send; nobody is invited.
2. **Places for a send** are claimed once: a role that uses a place (point 12) is refused when the places used plus the addresses pass the limit. Hiring owners and interviewers are never refused.
3. **A send has a key**, made when the form opens and kept on each invitation. A second send with the key makes and sends nothing and answers the first one's people without a link: a link is shown once, and "Make a new link" gives another.
4. **The inviter's words** (up to 500 characters) are kept on the invitation and shown, as plain text, in the email and on the join page; never in a subject, a log or an audit value. The join page names the inviter by their display name only; an inviter whose account has no name is not named by their email on a public page.
5. **The role's "can" and "Cannot" lists** on the form are the join page's lines and the actions the permission table refuses the role, each held against the module's `authorize` by a test. A hiring owner is not said to decide who goes forward: recruiters record decisions (point 9).

## Settled while building groups (AIV-P2-214, AIV-P2-215, 27 Dec 2026)

Each follows from point 11; the owner can change any of them.

1. **Groups reuse the job scope; they are not a second mechanism.** `withWorkspace` resolves one reach for a member: a hiring owner's or interviewer's grants, or, for a recruiter in at least one group, the groups' clients and jobs and the per-job choices. It sets `app.job_scope = 'granted'` with `app.job_ids` and `app.client_ids` as it did for grants, and `authorize` checks the same reach ([ADR-005](ADR-005-workspace-tenancy.md) point 6). Only a recruiter is narrowed by a group: the owner and admins never are, and a hiring owner or interviewer in a group keeps their grants.
2. **What a group holds.** An agency's group holds clients, and a job follows its client; an in-house team's group holds jobs. A client, and a job, is in one group at most, by a unique key. A person may be in several. The leader is a member of the group, one per group.
3. **A choice for one job.** An admin may set, for one recruiter on one job, "Not on it", "Can look" (reads only) or "Works on it"; no row means the groups decide. "Not on it" wins over the group and over a client match, in the policy (`app.job_hidden_ids`) and in `authorize`. A choice does nothing while the recruiter is in no group. It is kept in `workspaces.recruiter_job`, not `job_grant`, so a "Not on it" row can never be read as a grant.
4. **An entry point that names no job.** For a recruiter in a group it passes on the role, as it does for a recruiter in none, by naming `JOBS_IN_REACH`; the use case behind it then checks the stored record's job. A job action that names nothing at all is refused for them (it fails closed), as it is for a hiring owner. An action on candidate data, or on figures made of it (`CANDIDATE_DATA_ACTIONS`: adding, renaming, archiving and merging people, duplicates, evidence requests, uploads, insights), is refused for them unless it names a job they reach, and never on a job they only look at when it writes: the candidate could be on a job outside their groups. Asking the assistant is not one of them (AIV-P2-220): a question names no job, and every read and confirmed command behind it is authorised by its own module on the job it reads; a proposal is read again when it is confirmed.
5. **Adding work.** A recruiter in a group lists only their groups' clients and the client of any other job they see, cannot add a client (it would be in no group, so they could not see it) and cannot rename or archive one outside their groups. A job they add for one of their groups' clients is theirs through the client; a job with no client they keep through a "Works on it" row written with the job, audited; a job for a client outside their groups is refused, also where they list that client only because an admin gave them one of its jobs. Choosing a group for a new job belongs to the groups screen (AIV-P2-216).
6. **Removing a person** from the workspace takes them out of their groups and drops their choices, in the removal's transaction. A group they led has no leader until an admin names one.
7. **No one is half narrowed.** Jobs (AIV-P2-215), candidate records (AIV-P2-219) and the gathered lists (AIV-P2-220) all apply the reach before any screen can put a person in a group (AIV-P2-216). Between those tickets a recruiter in a group was refused on what was not narrowed yet, never shown everything.
8. **Who may interview** is one rule (`whoMayInterview`, and `canInterviewAsSystem` where no member is signed in): the owner, an admin, a recruiter unless a group narrows them away from the job or to looking only, and a hiring owner or interviewer granted the job or its client.
9. **An in-house team whose groups hold jobs cannot become an agency** until the jobs leave their groups: an agency's group holds clients only. Deleting a group, which gives its recruiters every job back when they are in no other, writes one audit entry for each person, client and job it held.

## Settled while building candidates under a group (AIV-P2-219, 27 Dec 2026)

Each follows from point 11; the owner can change any of them.

1. **A person follows their applications.** A recruiter in a group reaches a person only through an application on a job they see. Someone who applied to two groups' jobs is one record, seen by both; each sees their own job's application and nothing of the other: not the job, its stage, scores, notes or messages. A person on no job they see is not found by list, search or exact email.
2. **Both layers again.** The use cases authorise every person-keyed action through one rule (`personAccess` in the candidates module, fed by intake's read of the people on the caller's jobs), and row-level security narrows the same rows under a setting of its own, `app.person_scope`, set only for a recruiter in a group: `intake.application` to the jobs they see, `candidates.person` to people with such an application, a person's identifiers with the person, a team note with its job. A merged record follows the record it was merged into, one step.
3. **The new policies narrow only when the setting is set.** Unset, as a worker, a hiring owner and the previous image leave it, they narrow nothing: a policy that failed closed on an unset value would break every worker job in the release that adds it ([ADR-004](ADR-004-database-and-migrations.md) point 3). The tenant policy is untouched. Making them fail closed needs every system path to set a scope first, in a release of its own.
4. **What the workspace does as itself.** Matching an arrival to its person must see everyone, or a recruiter in a group would double a person known to another group. That match runs with the person scope lifted (`asWholeWorkspace`) and returns only the person's id, so the arrival is filed under the one record and nothing says the person was known. Whether a person is also on a job the recruiter does not see is read the same way, as a yes or no that names no job.
5. **Touching a person whole.** A merge, an archive or a restore of someone who is also on a job the recruiter does not see is refused with "Ask an admin to do this.", which names no job. Renaming and correcting the email of a person they reach is allowed, on a job they work on, not one they only look at.
6. **A merge the workspace makes by itself** when an arrival proves two records are one person (AIV-P1-018) still runs for an arrival a recruiter in a group adds, also when a record has an application they do not see: it is the workspace's rule, audited as the system, and it tells them nothing. The same merge by hand is theirs only when neither record is on a job they do not see.
7. **A merged record follows its survivor one step.** A record merged into a second that was merged into a third is not read by them even when the third is on their job; its contact details are then not offered. Follow the chain in the policy if a pilot ever holds such a record.
8. **Shared proof, and what entered through the other job.** A person's CV, repositories, and documents and links sent with no request are their shared proof: both groups see them. What entered through one job alone stays with that job: what an evidence request was answered with, a reference call, an interviewer's summary or scorecard. A recruiter in a group does not get those for a job they do not see the person on, in lists, search, files, drafts or counts. A link the candidate sent for both jobs is both jobs'. A confirmed GitHub sign-in proves the person's account, so it is shared, whichever request it was made for.
9. **Scores rest on nothing of the other job.** What a candidate answered to one job's evidence request is never mapped to another job's competencies (AIV-P1-042, `outside_request`), a linked interview note is never mapped again, and a reference call is read for its own job. So a score on a recruiter's job cites only what they can open.
10. **Correcting an email to one already held** still says it is held, also when the holder is a person they cannot see. It tells them an address exists in the workspace and nothing else; the alternative is two people with one address.

## Settled while building the gathered lists under a group (AIV-P2-220, 27 Dec 2026)

Each follows from point 11; the owner can change any of them.

1. **Figures.** For a recruiter in a group every figure (hires, shortlists, decisions, evidence coverage) is worked out from the jobs they see, and the page and the My desk card say "Your group's jobs". A figure with no data still reads "Not yet available" (AGENTS.md 1.7). They read the workspace's baseline and cannot set it: it has no job, so it is an admin's.
2. **Notifications and their emails.** A notification about a job is stored only for the admins and recruiters who see that job, and the recruiter it names is told alone only while they see it. Every email to a member that names a job is checked again when it is sent, against the member and the job, the client's reply about a shared pack included: once a job leaves a recruiter's reach, their rows about it are no longer returned and no email about it is sent.
3. **The assistant.** A recruiter in a group asks on their role: `assistant.ask` names no job, and every read and command behind it is authorised by its own module with their reach, so it is not one of `CANDIDATE_DATA_ACTIONS`. A candidate's evidence goes to the model only when it is linked to the competencies of the job the page is on. A proposal made before the reach changed is refused when it is confirmed. Everything sent to the model is redacted with the whole workspace's names, read as the workspace and used for nothing else, as it was before groups ([ADR-006](ADR-006-ai-on-azure-foundry.md) point 7): a hidden person's name inside evidence on their own job, or typed by them, never reaches the model. They are given a name back only for people they reach. One consequence is accepted: if they type the exact name of someone they cannot list and the model repeats it, they read the generic redaction mark where a stranger's name would be repeated as typed, which tells them the name matched someone in the workspace and nothing more. The alternative sends a hidden candidate's name to the model.
4. **The ChatGPT and Claude connector.** Every tool resolves the stored job, so a job, candidate or interview outside the reach answers exactly as an unknown one and writes nothing; a waiting confirmation is authorised again when it is applied, by the model or by the person's click. A registry test fails for a tool with no scope case.
5. **Files.** A file is opened or named only when it belongs to a person on a job they see: held by evidence, sent as an answer to a request on that job, or arrived with an application to it. A file outside the reach answers as a missing one, with no audit entry. Their own uploads name the job they are for.
6. **Evidence search.** The names used to redact a query are read as the workspace, so a hidden person's name is redacted before the text is embedded; the results hold only candidates and jobs they see.
7. **Hired elsewhere.** A recruiter in a group is not told that a person was hired on a job they do not see, so that person can still be added to their own job. An invitation to someone hired anywhere in the workspace is refused without a reason.

## Settled while building "Add many at once" (AIV-P2-210, AIV-P2-211, 27 Dec 2026)

Each follows from the points above; the owner can change any of them.

1. **One list per workspace.** The owner and every admin see and correct the same list; bringing another file replaces it, and nothing can be changed while it is being sent. It holds the rows only, never the file, and is deleted 30 days after it was brought, last sent from or places were asked for.
2. **A list gives Admin or Recruiter.** "Owner" is no such role (point 10); a hiring owner or an interviewer needs a job, which the list does not carry, so they are flagged and never sent from here. A group of the workspace is kept on the row and shown, but not applied (AIV-P2-216); any other group must be left out first.
3. **Of an email listed twice the first row stands**, and only the later ones are flagged.
4. **Someone whose invitation is still open is "Already invited"** and is left out: their invitation holds its place already, so the same file brought again after a part of it was sent invites nobody twice and asks for no place twice. An invitation whose link ended holds no place, and that person can be invited again.
5. **Confirming sends exactly the people the preview counted.** If one of them is not ready any more, or there are too few places, nobody is sent and the page shows the list as it is. After that each person is invited on their own, by the worker, as whoever confirmed: their right, the row and the places are asked again for each. Someone who is not sent stays in the list with the reason.
6. **Places go in list order** at the send too: a person is invited only when everyone waiting before them would also fit.
7. **The email is written at the confirm**, by the web app, and the worker fills in each person's own link. It names the day the link stops counted from the confirm, so never a later day than the link's.
8. **"Ask for more places" is one support request per list**, whoever presses it, with the number and the workspace's id, and no name or email. It needs no preview: it contacts Credalent, not the people in the list. Nothing promises when it is answered.
9. **Where no email leaves**, each link is made in the confirming request and shown once, also when it stops half way; "Make a new link" in Team gives another.

## Settled while building one person's page and the hand-over (AIV-P2-212, AIV-P2-213, 27 Dec 2026)

Each follows from the points above; the owner can change any of them.

1. **`paused` comes in two releases** ([ADR-004](ADR-004-database-and-migrations.md) point 3). The first allows the member status and makes every reader know it: a paused person is refused on the next request (web, MCP, a connected assistant), is offered and sent nothing by the web app or the worker, keeps their role, jobs, groups and place, reads "Paused" on the team pages, and is not brought back by an invitation. Nothing writes the status and no screen offers it, because the image before that release would count their place as free and let an invitation make them active again. "Pause access" and "Resume access" ship only once the first release is live in every environment that holds data. An API key a paused person made belongs to the workspace and keeps working.
2. **Nobody changes themselves.** An admin's own role, jobs, sessions and membership are refused on their page (403), as the owner's are; an admin who wants to step down asks another admin. "Sign out everywhere" on one's own account is on the account page.
3. **"Sign out everywhere" reaches every workspace**, because a session is the person's, and the dialog says so. Only a person of the admin's own workspace can be named, never the owner. The sessions and the audit entry `member.signed_out` are one transaction.
4. **Open work** that must have a new holder before a removal: the open jobs the person is hiring owner of; the interviews they hold that are not completed or cancelled, and those whose offered times name them; the evidence requests they made that wait for an answer, drafts included, because the answer is sent to who asked; and their support requests that are not closed. A closed job loses its hiring owner with the removal, as before.
5. **Who may hold it** (`mayHold`, the one rule): a job's hiring owner is the owner, an admin or a hiring owner; an interview goes to anyone active, less a recruiter whose group keeps them off the job or to looking, and less someone already on that round; an evidence request to those who send them, under the same reach; a support request to anyone active. A hiring owner or interviewer given an interview is given its job with it.
6. **The duty to fill a scorecard in moves with the interview; a draft does not.** An unsubmitted draft is deleted at the hand-over and `interview.handed_over` records that there was one, never what it said. This departs from the tickets' line (AIV-P2-213) that unsubmitted scorecards move with their interview, on [AGENTS.md](../../AGENTS.md) 1.6: the new interviewer would submit another person's words as their own, and the score would cite an interview they did not hold. The preview says that the scorecard starts empty, and how many of the interviews were already held, so the person who leaves can submit theirs first. The new interviewer of an interview already held gets no "you have an interview" email, only the overdue reminder.
7. **One transaction.** The members are held first, the open work is read again under that hold, and anything unassigned or given to someone who may not take it refuses the whole removal. The person's bookings are held too, in the order scheduling takes them, so no interview is booked for someone who is being removed.
8. **What ends with a role.** Someone who becomes a hiring owner or an interviewer loses their ChatGPT and Claude connections (point 9 of the decision) and their Microsoft Teams connection, each audited `role_changed`; the preview says so. A connection is the person's, so one they also used in another workspace is connected again from there.
9. **Who a candidate writes back to.** An evidence request's later reminders are signed by its new holder and replies go to them. The email already sent keeps the address of the person who left.
10. **What the page leaves out:** "Lately" says what the person did, not to whom, since the log holds ids; there is no "See all in the audit log", because the recruiter app has no audit log page.

## Settled while building asking to join (AIV-P2-218, 27 Dec 2026)

Each follows from the points above; the owner can change any of them.

1. **The domain is the admin's own, and verified because identity says so.** An account exists only from a verified email ([ADR-009](ADR-009-identity-and-account-model.md) point 4: `trustedEmail`, `identity.user.email`), the same fact an invitation's acceptance rests on; there is no separate "verified" field to read. It means verified when the account was made; and once a company's own provider signs people in (AIV-P1-057), a provider may assert only its own domains, or it could name anyone's here. The domain is the whole part after the "@": a subdomain is another domain. Public email providers, some with a domain per country, are refused from one list in code (`modules/workspaces/src/domain/join.ts`), which the sign-up form's company name uses too. The domain stays the one it was turned on for, also when that admin leaves: another admin turns it off, and on again for their own.
2. **Before a workspace is open, one narrow read** ([ADR-005](ADR-005-workspace-tenancy.md) point 4): the ids of the workspaces that turned this on for the caller's own domain. Each one's name and status are then read inside its own scope, and one that is not active, or whose team the person is on (paused included), is left out.
3. **Outsiders learn nothing.** The page says nothing at all when nothing is offered, and asking for a workspace one is not offered (unknown, another domain's, turned off, not active) has one answer. The only thing a colleague learns is the names of their own company's workspaces that turned this on.
4. **Asking stores a request and nothing else.** It holds two opaque ids and times. One is open per person and workspace, by a partial unique index; one nobody answered in 30 days has lapsed: it is not listed and cannot be answered, and asking again renews it. As for an invitation, no job runs at that moment and no entry is written for it. A person asks at most 5 times an hour.
5. **"Yes" follows the rules of an invitation:** a role that is never owner, a place claimed for a role that uses one, and jobs of this workspace for a hiring owner or an interviewer. It never brings back a paused person. Someone who was removed may ask again, and the request and its preview say they were on the team before: letting them back in is the admin's informed choice. A yes takes back the person's open invitations to the workspace, so they hold one place; joining by an invitation, and being removed, end a request that still waits, each audited. A yes and an acceptance at the same moment take turns, and the second changes nothing. "No" adds nobody, and the person may ask again. Nobody is emailed: admins see the requests on Team, and the person sees on their next page that they are in, still waiting, or may ask again.
6. **Turning it off ends every request still waiting,** each with its own audit entry before `join.turned_off`. The audit log holds the ids and the role, never the domain: beside the admin who turned it on it would be a person's.

## Consequences

- A new operator role cannot be built from the console; adding one is a code change to the permission map and this table.
- `ops.operator` holds employees' emails in the database, which ADR-012 point 1 kept out of it. The secret stays the recovery path: with the table lost or wrong, the listed Owners still get in.
- The architecture rule `ops-platform-operator-policy` also fails an `/ops` entry that names no action (AIV-P2-199).
- Not possible as drawn, and left out: device names and sign-in places, "Continue with Microsoft", our own second-step screen, a grace period for two-step sign-in, building a new role.
