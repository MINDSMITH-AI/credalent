# Operator console

The console at `/ops` is for the people who run Credalent. It is not for workspace admins. Who may open it, what it reads and how it is audited: [ADR-012](../adr/ADR-012-operator-console.md). The team is kept in the database (`ops.operator`) with one role each: Owner, Admin, Sales, Marketing, Support, Quality or View only; what each role may do is the table in [ADR-029](../adr/ADR-029-team-model.md) point 6, and a page or action outside a person's role answers 403. The emails in `PLATFORM_OPERATOR_EMAILS` are the first Owners and the way back in: each is an Owner whatever the table says, and cannot be paused, demoted or removed from the console. If the setting is unset, empty or invalid, nobody gets in, even with people in the table (fails closed). A paused person, or one past their last day (a UTC day), is refused on their next request. There are always two Owners.

**The emails go only into the Key Vault secret or your `.env.local`.** They never go in the repository, an issue, a PR, a log or CI output (AGENTS.md 1.1, 1.11). Tests use the synthetic Pia Platform and Theo Platform ([personas](../00-product/personas.md)).

## Signing in as an operator

1. Sign in on the normal sign-in page (`/sign-in`) with your own account on the same External ID tenant ([recruiter sign-in](recruiter-sign-in.md)).
2. Signing in opens `/ops` when you belong to no workspace (AIV-P2-058); otherwise open `/ops`. If you were not signed in, `/ops` sends you to sign in and brings you back.
3. You see "Credalent operations" and "Signed in as a Credalent operator." Anyone else gets the 403 page.

### Second factor (AIV-P1-396, ADR-012 point 10)

<a id="second-factor-owner"></a>The console opens only when your sign-in proved a second factor: the tenant's ID token lists `mfa` in `amr` (or carries the `acr` set in `AUTH_ENTRA_MFA_ACR`). Without it `/ops` sends you to `/sign-in?next=/ops&error=mfa_required`; sign in again and complete the tenant's second-factor prompt. A Google sign-in ("Continue with Google") counts as the second factor and opens the console for a listed operator (AIV-P1-456, ADR-012 point 10 amended); keep 2-Step Verification on for that Google account, because the app cannot see it. The tenant asks for the second factor through a Conditional Access policy on the "Credalent operators" group, an owner step listed in [recruiter sign-in](recruiter-sign-in.md#second-factor-owner).

The home page (AIV-P2-051) shows platform counts, each marked "Observed" or "Not yet available": workspaces by status (Active, Trial ended, Waiting for approval with the oldest waiting age, Suspended, Not approved), AI tokens today (UTC) across workspaces with how many are at 80% or more of their daily budget and how many at it, and the live catalogue version with "1 draft waiting · last edited …" (the draft's last save, `jobs.catalogue_version.revised_at`) or "No draft", and the draft's eval state. Each tile links to the page to act on: approvals, the workspaces list filtered by status (`?status=`) or sorted by today's AI tokens (`?sort=ai`), or the catalogue. A tile whose read fails says so and the others still show. The counts read every workspace in its own scope, like the list.

Your email must be the one the identity module stored for you: your verified sign-in email, lower-case. The list is compared case-insensitively.

## Setting the list on Azure dev (owner)

Agents never write Key Vault or apply infrastructure (CLAUDE.md 7). Sign in with MFA first: `az login`, then `az account set -s "Subscription 1"`.

1. **Create the secret before the Bicep apply.** `infra/modules/web.bicep` references `platform-operator-emails` in Key Vault. If the secret is missing, the new revision fails to start. Set it once, with the operators' emails comma-separated (you need Key Vault Secrets Officer on the vault):

   ```sh
   az keyvault secret set --vault-name kv-credalent-dev-<6 chars> --name platform-operator-emails --value '<email 1>,<email 2>'
   ```

   To keep the console closed for now, set any value that is not an email list, for example `none`. The app then logs `platform operator config invalid` at start-up and lets nobody in.

2. **Apply the web Bicep change** (the what-if and create commands are in [infra/README.md](../../infra/README.md)). A normal deploy (`deploy.yml`) only swaps the image, so it does not add the setting. Until this apply runs, the console fails closed.
3. **Changing the list later:** set a new secret value with the command in step 1. Then restart the active revision, because the app reads its settings when it starts:

   ```sh
   az containerapp revision restart -g rg-credalent-nonprod -n ca-credalent-web-dev \
     --revision "$(az containerapp show -g rg-credalent-nonprod -n ca-credalent-web-dev --query properties.latestRevisionName -o tsv)"
   ```

   Once the revision restarts, a removed operator gets 403 on their next request.

## Setting the list locally

Add the emails to the repository-root `.env.local` (untracked), then restart `pnpm dev`:

```sh
PLATFORM_OPERATOR_EMAILS=pia.platform@example.com,theo.platform@example.com
```

Use your own sign-in email locally, or a synthetic one with the mocked provider. Leaving it empty keeps the console closed.

## When it does not let you in

- **Sent back to sign in with "a second factor" every time:** the tenant's ID token does not prove one. Use "Continue with Google" instead, which counts as one (AIV-P1-456), or: Check the Conditional Access policy covers you, then the token's `amr` and `acr` ([recruiter sign-in](recruiter-sign-in.md#second-factor-owner), step 2).
- **403 for an operator:** check that the email in the list is the one you sign in with, and that the app restarted after the change. If the log shows `platform operator config invalid`, an entry is not an email (watch for a trailing comma or a space inside an address). The whole list is then ignored.
- **The revision does not start after the apply:** the `platform-operator-emails` secret is missing from the vault, or the app identity cannot read it. Create it (step 1) and restart the revision.

## Workspaces

`/ops/workspaces` lists every workspace, newest first, 10 per page: name, type, created date (in the time zone the column header states), active members, jobs, status and plan ("Coming soon" until recruiter pricing, AIV-P5-013; no price or plan shows during the pilot, AIV-P2-094). Demo and test workspaces carry the "Synthetic" badge. Search matches part of the name in any case; the search is sent in the request body, so it never appears in a URL. Open a workspace for its page at `/ops/workspaces/<opaque id>`.

**One page per company (AIV-P2-245).** The page has a tab for each kind of record, each its own address under `/ops/workspaces/<id>`, showing that company's records only, 10 a page. A tab your role may not open is not drawn, and its address answers 403. Subscription and Invoices and payments are not found while the pilot runs.

| Tab                   | Address           | Who                              | Shows                                                                                                          | Starts, with the company chosen   |
| --------------------- | ----------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Overview              | (the page itself) | every role that sees workspaces  | status, first admin, AI limit, support access, platform facts, operator actions                                |                                   |
| People                | `/people`         | Owner, Admin, Sales, Support     | [A company's people](#a-companys-people-aiv-p2-204)                                                            |                                   |
| Subscription          | `/subscription`   | Owner                            | the subscription with its actions, billing details, deleted subscriptions                                      | a subscription, or a change to it |
| Invoices and payments | `/invoices`       | Owner                            | invoices and credit notes, with the day paid and the bank's reference                                          | Create an invoice                 |
| Support               | `/support`        | Owner, Admin, Support            | its requests, open and solved (never a candidate's question)                                                   | New request                       |
| Messages              | `/messages`       | Owner, Admin                     | messages sent to it by name, to all companies, and about a known problem once sent to it; "Sent to" says which | Write a message                   |
| Activity              | `/activity`       | Owner, Admin, Quality, View only | the audit log's entries about it, and those on an invoice, subscription or support request of its              |                                   |

The console shows platform facts and counts only, never a member, a candidate or a job's content. Each workspace is read inside its own scope under the normal tenant policies (ADR-012 point 6). The list comes from `workspaces.directory`. On Azure dev, workspaces created before AIV-P2-036 are listed only if they were someone's active workspace when it deployed (the migration backfills from that table); a dev workspace missing from the list was nobody's active workspace (it may still hold real data on dev, AIV-P1-460). The list reads every workspace on each search, so it slows down past a few hundred workspaces; the upgrade is the `aivera_ops` role in ADR-012.

## A company's people (AIV-P2-204)

"See everyone" on a workspace's page opens `/ops/workspaces/<id>/people`: who is in that company, with name, email, workspace role, last active and whether they use a place, and the invitations nobody accepted yet. Owner, Admin, Sales and Support may open it; Quality, View only and Marketing get 403. Every opening is written to the platform audit log (`ops.workspace_people_viewed`, the workspace's id). It shows no job, candidate, CV or score, and gives no access to the workspace.

Owner, Admin and Support can also send two emails from it, where email is sent (`OUTBOUND=on`); elsewhere the page says they are not available:

- **Help to sign in:** after a preview, an active member gets one email with the address of the sign-in page and where to set a new password. It holds no password and no link that signs anyone in. One per person an hour: a second press inside the hour sends nothing and the page says so. The worker sends it only while the person is still an active member of that company. A paused person has no button.
- **Send again** on an invitation: a new link replaces the old one, which stops working, and is emailed to the invited address, from the person who invited while they are still an active member, otherwise from the workspace. You are never shown the link. If the link had ended and the role uses a place (admin, recruiter), the company needs a place free: with none the page says "no place free" and nothing is sent, until the company frees one or gets more. The email says "the jobs you are given" or "the group you are given" in place of their names, because the console reads no job and no group.

Neither is offered for a workspace that is suspended, not approved or still waiting; the page says so. Both are written to the platform audit log and to the company's own log, with you as `operator` (`member.sign_in_help_sent`, `invitation.link_reissued`), by ids only.

### More places, and a company's owner who has left (AIV-P2-205)

Two cards sit beside the list, each only for a role that may use it; any other role sees no card and is given none of its figures.

- **Places** (Owner, and Admin with a second person): "4 of 10 used", then "One place more" up to the number the company should have. Give a reason of at least 10 characters and press "Save 12 places": a preview shows the places before and after and, for an Owner, what the next invoice becomes. An Owner's confirm gives the places from today, once, on the plan the company has, and the company's owner gets an email with the two numbers (no price) where email is sent. An Admin's confirm only asks: the card reads "A second person must agree." and the places stay as they are until an Owner or another Admin agrees on the console home, where they read the same places first. A reason with an email address or a phone number is refused before anything is asked. While that request waits the card shows it in place of the number, and saving again asks nobody again. The card never gives fewer places or another plan: that is "Change plan or seats" on the workspace's page, an Owner's alone. It reads "Not available for this workspace." while the pilot runs, and for a workspace with no subscription, with an end day, or with a change of plan still to come.
- **Change the owner** (Owner only, always with a second person): only when the owner has left and nobody in the company can hand over. Choose one of the company's active admins, give a reason and press "Ask a second person". Nothing changes. On the console home another Owner reads who the owner is, when they last signed in and who would replace them, and agrees or refuses. On agreement the owner gets an email naming the day, 3 days on, until which they can sign in and choose "Stop this change" on their Roles page; the card shows the change as waiting. If they stop it, nothing changes, both of you get an email (where email is sent) and the audit log says so; to go on, ask and agree again. If they do not, the worker makes the chosen admin the owner and the old owner an admin within 10 minutes of that moment. The change ends at once, for good, if before then the chosen person is demoted, paused or removed, the owner hands over by themselves, or the workspace is suspended (the owner cannot stop anything in a suspended workspace, so the days must not run there): making the person an admin again, or reactivating the workspace, brings nothing back, and you ask and agree again. The email tells the owner to open that workspace by name: its link opens the workspace they used last. Nobody is emailed when it is applied or cancelled: read the audit log (`owner.changed`, `owner.change_cancelled`).
- The card says why it is not available: where no email is sent (`OUTBOUND` off: the owner could not be told, so the pilot has no change of owner from the console), with no active admin to choose, for a workspace that is not active or has no owner yet, while a hand-over can still be undone, and while a change already waits.

Every step is in the platform audit log and the company's own (`workspace.plan_changed`; `owner.change_waiting` with your reason, `owner.change_stopped`, `owner.change_cancelled`, `owner.changed`), by ids only.

## The team and its roles

"Team" in the menu (`/ops/team`, AIV-P2-201) is for Owners and Admins; every other role gets the 403 page and no name or email. "People" lists everyone on the operator team: name (your own row reads "(you)"), email, role (with "Paused" when paused), when a second factor was last used on a console sign-in ("Not used yet" until then; the app cannot see whether one is set up, only that a sign-in used one), and when the person was last active. Last active is `identity.user.last_active_at`, written at most once every 5 minutes per person on a signed-in request, so it can lag by up to 5 minutes. The filters show Owners, Admins, Sales and marketing, Support and quality, and "Invited": the invitations nobody has accepted yet, each as "Invited by <name>", the role and "Not joined yet" (or "Not joined, link ended"), with "Send again" and "Take back". An Owner named in `PLATFORM_OPERATOR_EMAILS` is listed even before their first sign-in, without a name.

"Roles" (`/ops/team/roles`) shows the seven roles with who holds each, and every action against every role: "Yes", "Only when a second person agrees" or "No". The table is generated from the permission map the server checks (`OPERATOR_PERMISSIONS`), so it cannot say something the server does not do. Adding people, changing a role, pausing, signing out and removing someone are below.

### Adding someone (AIV-P2-202)

Nobody edits the secret to add a person any more. `PLATFORM_OPERATOR_EMAILS` is only the first Owners and the way back in; everyone else is invited from the console.

1. "Team" > "Add people" (`/ops/team/new`), Owners and Admins. Type the work email (several with a comma between them, at most 20), choose the role, and "No end date" or "Until a day" with the last day (a UTC day: access works through it and stops by itself the next day; an Owner has none). The right-hand card lists what the role can do alone, only with a second person, and cannot, from the permission map; an action no page checks yet is left out.
2. The button opens a preview of who gets which role. On confirm each person gets one email, from you, with a single-use link that works for 7 days. An address that is incomplete, written twice or already on the team is named under the field and nothing is sent to anyone.
3. **An Admin cannot invite an Owner** (403). **An Owner invitation only asks**: the button reads "Ask a second person to agree", and nothing is sent and no link exists until a second Owner agrees on the console home (a second person's OK, below).
4. The person opens the link (`/invite/team?token=…`), signs in **with the invited email and two-step sign-in**, and presses "Join the team". The console then asks them to sign in once more, as it asks anyone who became an operator after signing in. A sign-in with one step is told to sign out and sign in with two; another email, a used, expired or taken-back link all read "This invitation is no longer valid." Joining gives nothing in any workspace.
5. Until they join, the list shows them under "Invited". "Send again" makes a new link and ends the old one (the 7 days restart); "Take back" ends it at once. A row offers only what you may do: an Admin gets neither on an Owner invitation, and an Owner invitation whose 7 days have passed cannot be sent again by anyone: invite the person again, and a second Owner agrees again.
6. An invitation works only while the person who sent it could still send it: if they are removed, paused, past their last day or moved to a role that may not invite that role, the link reads "This invitation is no longer valid." and the list reads "Not joined, link ended". "Send again" then makes you its inviter and the new link works (an Owner invitation is invited again instead, with a second Owner's agreement), or invite the address again. An invitation whose own last day has passed is ended too: invite again with a new day. Removing someone also takes back the invitations they sent. An address holds one invitation at a time: to invite someone on other terms, take the open one back first.

Where `OUTBOUND` is off (the pilot), no email is sent: after sending, each link is shown once to copy and send yourself, and "Send again" reads "New link". An Owner invitation agreed there has no link on anyone's screen; use "New link" on its row. The tenant must ask the invited person for a second step: put them in the "Credalent operators" group first ([recruiter sign-in](recruiter-sign-in.md#second-factor-owner)), or they sign in with Google.

Only the SHA-256 of a link is stored (`ops.operator_invitation`). The platform audit log holds `operator.invited`, `operator.invitation_resent`, `operator.invitation_withdrawn` and `operator.invitation_accepted` (with `operator.added` in the inviter's name) by the invitation's id and the role, never an email.

### Changing, pausing, signing out or removing someone (AIV-P2-203)

"Open" on a row goes to the person's page (`/ops/team/<their team row's id>`; the address never holds an email). A configured Owner who has not signed in yet has no page.

- **Role:** choose another role, read "From Support to Quality.", "Save the change", confirm. It applies at once: their next support action answers 403 and quality actions work. They get "Your role on the Credalent team changed" by email where `OUTBOUND` is on; where it is off, tell them.
- **For how long?:** "No end date" or "Until a day" with the last day, then "Save the last day". An Owner has none; to make someone with a last day an Owner, choose "No end date" first.
- **Pause access / Resume access:** a paused person is refused at once; resuming gives the same role back.
- **Sign out everywhere:** every session of theirs, in any browser, is refused from then on (`identity.user.sessions_valid_after`). If the page says they were signed out but the record could not be written, the sessions have ended: press it again to write the audit entry. They can sign in again unless they are also paused or removed. Audited `operator.signed_out`.
- **Remove from team:** if they hold open support requests, choose who takes them ("Hand over and remove"): the requests move and the access ends in one transaction. If the chosen person was removed, paused or moved off support meanwhile, nothing changes and you are asked to choose again. With no open requests, removal is direct. The shared saved answers need no hand-over. What they did stays in the audit log under their id.
- **Lately** shows their last five entries in the platform audit log (what and when), with "See all in the audit log".

What is refused, on the server, whatever the page shows: an Admin changing, pausing, removing or signing out an Owner, or making one; any other role changing anyone; changing your own role, pausing or removing yourself; changing an Owner named in `PLATFORM_OPERATOR_EMAILS`; and any change that would leave fewer than two active Owners ("There must always be two owners."). **Making or removing an Owner needs a second person**: the button reads "Ask a second person to agree" and nothing changes until another Owner agrees; with only two Owners, removing or demoting one is refused when it is asked.

To take an Owner named in the secret off the team, take their email off the secret (owner step, above); their row then gives no access.

On the master data pages, a role that may only read (Admin, View only) is offered no Add, Edit, Change state, import or review decision: those pages and actions answer 403 for it.

## A second person's OK

Some actions are never done by one person (ADR-029 points 6 and 8): suspending a workspace, publishing master data, which today is every master data save, and making or removing an Owner of the operator team (an Owner invitation, a role change to or from Owner, removing an Owner). For a role the table marks "2", the action's own button only **asks**: nothing changes, and the request waits for 24 hours.

- The console home lists "Waiting for a second person": what will happen, who asked and until when it is open. Each operator sees only the requests their role may do. The person who asked sees "Waiting for a second person" on their own request and cannot agree to it or refuse it. They alone can **Take back** a request asked by mistake: it opens a preview naming the change, and on Confirm the request leaves the list for everyone, nothing changes, nobody can agree to it any more, and the same change can be asked again at once.
- A master data save is checked before it is asked: it is run and rolled back, so a duplicate, a taken key, a stale version or a fairness rule is refused on the form as before, and only a save that would go through waits. Its button still reads "Save", and the bottom bar says "A second person approves before this goes live." (the suspend dialog's button reads "Ask a second person to agree"). Asking again for a change that is already waiting adds nothing.
- "Agree" and "Refuse" each open a preview: what will happen, who asked, when, the reason and, for master data, every entry added, changed or archived with its old and new values, read from the stored request when the preview opens. Agree stays off until that is shown. Agreeing applies exactly what was asked, at once, in the name of the person who asked. Refusing changes nothing; the person can ask again.
- Restoring an archived master data entry (AIV-P2-244) is one of these changes: "Restore" on the archived row or record, with a reason. It comes back as a draft, offered to nobody until it is published; jobs that used it never changed. A region, a regional hint and a retired country cannot be restored.
- A request cannot be used when it is older than 24 hours, already used, refused or taken back, when the person who asked has since been paused, removed or moved to a role that may not do it, or when what it changes has moved on (the workspace is already suspended; master data was published by someone else in between, so its version is stale). The preview then says nothing changed: refuse it and ask again. Refusing works also when the person who asked has left.
- While a master data change waits, every master data page says how many are waiting. The change is not live until someone agrees.
- The platform audit log holds `approval.asked`, `approval.agreed`, `approval.refused` or `approval.withdrawn` (taken back) with the request's id, and the change's own entry names the person who asked, with their reason. No email carries a request.
- **A message to more than 500 people** (`/ops/notifications/new`) is counted on the server. Up to 500 people it is sent or planned at once. Above that the button reads "Ask a second person to send": nothing is stored, planned or sent, every page under Notifications says that a message waits, and the request is listed on the console home by the message's title. The second person's preview shows who it is for (every chosen workspace by name, 10 a page, or the known problem's title, with a note when that problem is already fixed; if the problem no longer exists nobody can say who the message would reach, so it can only be refused), how many people that is now (observed), how important it is, when it goes, its full title, text, button and target and, for a change, the title and time of the planned message it replaces; Agree stays off until that is shown. Agreeing sends or plans it at once in the name of the person who asked. The second person needs the rights the message itself needs: an "act now" message is agreed, or refused, by an Owner or Admin, never by Marketing, and so is one to workspaces chosen from a list. The person who asked keeps their own request in the list, with "Take back", even after moving to another role. The agreement covers the audience as chosen: if more people have joined by the time it goes, it still goes to all of them. Changing an agreed, planned message so that it still reaches more than 500 people asks again, and until someone agrees the planned message keeps the words that were agreed. A message sent without a second person that has grown past 500 by its time is held as before; "Edit" then asks a second person. A request whose time has passed, whose audience is empty or whose planned message has gone cannot be agreed: refuse it and ask again.
- With only two people able to agree (for example two Owners and nobody else with the role), a request waits until the other one is back. Nothing in the console goes around it.

## Suspending and reactivating a workspace

On a workspace's detail page, "Suspend workspace" opens the preview: members cannot open the workspace; published jobs come off the candidate site; candidates who applied are told the job is paused; nothing is deleted. Give a reason of at least 10 characters. It is recorded in both audit logs and **shown to the workspace's members**, so write it for them, with no name, email or internal note. Nothing is emailed. "Reactivate" works the same way on a suspended workspace. The "Operator actions" card lists each change with its time and reason.

Suspending needs a second person (AIV-P2-200, below): the button only asks, the page reads "Waiting for a second person" and the workspace stays active until another Owner or Admin agrees on the console home. Reactivating is done alone.

While a workspace is suspended:

- Its members can sign in, and see only "This workspace is paused by Credalent." with the reason, sign out, and their other workspaces if they have any. Every page, action, file, export, API key and ChatGPT or Claude tool is refused on the server (403 "This workspace is paused."), reads too, for every role (owner, 17 Dec 2026). A suspension recorded before reasons were shown to members shows no reason.
- A candidate who applied reads "This job is paused" under the application on their own page.
- Its public jobs are hidden from the candidate site (an old link reads "no longer open") and come back on reactivation.
- Candidates, rankings and scores are untouched: nothing is deleted, hidden or reordered (AGENTS.md 1.5, 1.8).
- The worker holds its queued work: emails, AI calls, reads and scoring wait in the database and run once after reactivation, a hundred a workspace a minute. Still sent or run meanwhile: erasure, a candidate's own codes, and Credalent's own emails (invoices, account and support notices).
- A held email goes after reactivation if its application still stands, including one a recruiter had scheduled for a day that has passed. An evidence reminder that fell due more than a day ago is not sent: the request reads Quiet. Link and reply-by dates are not extended.
- A candidate's evidence link still takes their answer and files; files are scanned at once, nothing is read or scored until reactivation, and no member can see them before it.

## Changing a plan or seats, and extending a trial

On a workspace's **Subscription** tab, the "Account actions" card (AIV-P5-057) shows the plan, seats, renewal day, a change still to come and the trial's end day. It is not shown while the pilot runs.

- **Change plan or seats** (a workspace with a subscription): choose the plan, the seats and "At the next renewal" or "Now", then Preview. The preview shows what changes and the next renewal's invoice before VAT, worked out on the server. Give a reason of at least 10 characters with no contact details, then Confirm. Fewer seats than are in use are refused; no member is ever removed. "Now" applies from today, with no part-period charge or refund (no invoice is made yet). A later change replaces one still to come, and the preview says so; choosing today's plan and seats cancels it. An add-on a change ends stays ended if the workspace moves back.
- **Extend trial** (a workspace with a trial end day): 7 or 14 days, at most 30 in all. The days are added to the end day, or to today if the trial has ended. Confirm with a reason.
- **When a trial ends** (Gulf midnight after its end day) nothing is paused, refused, hidden or deleted. The workspace reads the default plan, like any workspace with no subscription (that reading is the entitlement check's, AIV-P5-042), and the console shows it as "Trial ended": on its page, in the workspace list (`?status=trial_ended`) and on its own dashboard tile, not under Active. The workspace's admins, and no other role, see one notice on every recruiter page: "Your trial has ended. Contact Credalent.", with no price, lock or link. Extending or starting a subscription removes the state. None of this shows while the pilot runs.
- **Not built yet:** no email goes to the workspace admin (there is no email artboard), so tell them yourself. A trial starts when an operator chooses "Create workspace" on the Workspaces page (14 days, 3 places, an invitation to the first admin).
- **The first admin never got in (AIV-P5-084).** While a workspace has no member, its page shows the invitation: "Send again" (a new link, the same address) and "Change address" (the old invitation is withdrawn, a new one sent). For the roles that set up workspaces (Owner, Admin, Sales). Either way the old link stops working. Where email is off the new link is shown once: copy it then. Once anyone has joined, both are gone and the company manages its own invitations.

## Approving new workspaces

While "New workspaces need approval" is on (the default for dev and the pilot), a workspace created on the sign-up page waits: its creator sees "Your workspace is waiting for approval" on every recruiter page, and the server refuses new work in it. `/ops/approvals` lists the waiting workspaces, oldest first, with their type, created date and the creator's email.

- **Approve** opens the preview; Confirm makes the workspace active, and its creator can add jobs at once.
- **Reject** needs a reason of at least 10 characters. The creator sees "Your workspace was not approved. Reason: …". The workspace stays, with no new work, for audit.
- **The creator is emailed** with the decision, from you, where sending is on (`OUTBOUND=on`, dev and test): "Your Credalent workspace is approved" with a link into the app, or "Your Credalent workspace was not approved" with your reason. Replies go to your email. The email is queued in the same transaction as the decision, so a refused decision sends nothing. Where sending is off (the pilot, AIV-P1-165) no email goes: tell the creator yourself.
- **The switch** ("Turn off" / "Turn on", with a reason) changes only what happens to the next sign-ups. Turning it off approves nothing: workspaces already waiting stay waiting until you decide each one. Existing and seeded workspaces, and people invited into an existing workspace, are never affected.

## Moderating job listings

`/ops/moderation` (AIV-P5-026) lists published job listings that a rule flags (a photo request, an upper age limit, a gender, marital status or nationality asked for, or a request that applicants pay) and that no person has decided yet, oldest first, across every workspace. The rules only fill the queue: nothing is taken down until you decide. Candidate portfolios were dropped on 28 Dec 2026, so there are no portfolio addresses or reports to moderate.

- **No problem** keeps the listing published and takes it out of the queue. A listing held from search engines because it asks applicants to pay is then offered to them (JobPosting data, sitemap).
- **Ask for a fix** needs a message to the owner and a reason; the listing stays published.
- **Remove** needs the same; it unpublishes the listing as the recruiter's "Unpublish" does. Nothing is deleted: applications, candidates and scores stay.
- **The owner** (the person who created the job) is emailed your message and reason where sending is on; where it is off (the pilot), tell them yourself. A later change to the listing (an edit or a new publish) puts it back in the queue if a rule still matches.
- **Appeals (AIV-P5-062).** The email of an "Ask for a fix" or "Remove" links to a page where anyone who may publish the job can appeal that decision once, within 30 days. The appeal waits first in the queue (and under "Appeals"), and counts in the operator bell; until you decide, nothing changes on the candidate site. **No problem** accepts it: a removed listing goes back on the candidate site, unless the job is closed or past its closing day, its text names the client, or it was decided on or taken down since. A job the recruiter hid comes back hidden: its link works, but it is not listed. **Keep the decision** changes nothing. Both need a reason, which whoever appealed is emailed. The operator who made the first decision cannot decide its appeal unless nobody else on the team may moderate. Where sending is off (the pilot) no link is sent, so nobody can appeal in the app: take the appeal by hand.

## The default plan

A workspace with no subscription, or one that has ended or not started, reads the plan marked as the default (ADR-023 point 9). On `/ops/billing/plans`, a workspace plan on sale has **Make default** (and **Remove default** on the marked one): preview, reason of at least 10 characters, Confirm. Only one plan is marked; marking another moves the mark. **Mark one before turning `PILOT_MODE` off**: with none marked, those workspaces have every feature with no limit. The mark writes `plan.default_set` or `plan.default_cleared` to the platform audit log. The page is not found while the pilot runs. With the pilot off, a workspace sees locked what its plan does not include (`modules/billing/README.md`, "The guards"); a plan saved before the connector key existed (`api.connector`) has no value for it, so `/api/mcp` is off for it.

### Giving a workspace the connector back

With the pilot off (dev is: `infra/dev.bicepparam`), a plan saved before `api.connector` existed holds no value for it, so its workspaces lose ChatGPT and Claude when that release is deployed (ADR-023 point 10). A saved plan on sale never changes, so:

- **No subscription, or an ended one** (it reads the default plan): make a new plan that includes the ChatGPT and Claude connector, put it on sale and press **Make default** on it. The mark moves and takes effect on the next request.
- **Starting a subscription:** choose a plan that includes it, or agree an override on the subscription (`/ops/billing/new`): feature `api.connector`, value On, with an end date. The check of add-ons and overrides accepts it (`checkExtras`, an on/off feature).
- **Already subscribed to a plan without it:** open the workspace under `/ops/workspaces` and use **Change plan or seats** (AIV-P5-057) to move it to a plan that includes the connector and is sold for its billing period, **Now** or at the next renewal. The preview shows what the next invoice becomes. The action cannot add an override: an override is agreed only when a subscription is started.

### Until the worker's pilot setting is applied

With the pilot off, the web app enforces plans at once, but the worker reads `PILOT_MODE` from `infra/modules/worker.bicep` and runs as pilot until that change is applied. Until then, for a workspace with a subscription or a default plan:

- shortlist reminders can still go out for client links that read as locked;
- at the evidence quota, rows read "Not inspected yet" while the worker is in fact running them;
- checks the worker counts carry no overage.

## The search box

The box in the top bar finds workspaces by name, and, for a role that opens their pages, support requests (by number, such as CR-1004, or words of the title, solved ones too), privacy requests (by workspace name, or the last 3 to 6 characters of the request id: the queue's "Candidate · …abc") and flagged listings (by workspace name). Type at least 2 characters. Five of each at most, open requests first; it says when there are more. The support list (`/ops/support`) shows open requests, and "Solved" the fixed and closed ones. An account deletion that reaches several workspaces is one result, found by any of their names, and names none. It does not list candidate accounts: each is readable only as itself (row-level security), and the console never bypasses that. An email address or a phone number is looked up nowhere, and what you type is never put in an address or a log. Marketing has no box (AIV-P5-063).

## The bell and its emails

The bell in the top bar counts what needs you, by your role: workspaces to approve, requests for a second person (never your own), support requests, flagged listings and proposed skills. "Good to know" lists the last 30 days. It only opens pages. An item goes for everyone once one person handles it. "Email me what waits" at its foot is on until you turn it off (AIV-P2-230, AIV-P2-231, ADR-028 points 11 and 12).

The emails are sent by the worker, and only where `OUTBOUND` is on. The worker needs `PLATFORM_OPERATOR_EMAILS` from the same Key Vault secret as the web app (`infra/modules/worker.bicep`, applied by the owner). Until that is applied, or while the secret is invalid (the worker logs `platform operator config invalid`), it emails no operator; the bell works without it.

## Audit

Every operator action is written to the platform audit log `audit.platform_entry` (ADR-012 point 8). The app can only insert into it. Opening the console writes `ops.console_opened` once per browser session. Opening a tab of a company's page writes `ops.workspace_viewed` with the workspace's id, on the server before the tab renders (the People tab writes `ops.workspace_people_viewed` as before). A change of plan or seats writes `workspace.plan_changed`, and a trial extension `workspace.trial_extended`, to both logs with the reason and the values before and after. A suspension or reactivation writes `workspace.suspended` or `workspace.reactivated` with the reason, both there and in the workspace's own audit log with actor `operator:<user id>`, in the same transaction as the change. Approving and rejecting write `workspace.approved` and `workspace.rejected` (with the reason) the same way; turning the switch writes `ops.approval_mode_changed` to the platform log, with the value before and after and the reason. A moderation decision writes `listing.moderated` to both logs, with the job as target, the decision and the reason. An appeal of one writes `moderation.appealed` to both logs (the company's member is its actor, so their name shows only to roles that may see a company's people), and the operator's answer `moderation.appeal_decided` with the outcome and the reason. Adding or editing a feature of the feature master (`/ops/billing/features`, AIV-P5-039) writes `feature.added` or `feature.edited` to the platform log, with the reason and, for an edit, the values before and after; a feature's key never changes, and the page is not found while the pilot runs. Saving a plan as a draft (`/ops/billing/plans/new`, AIV-P5-027) writes `plan.created` with the plan as target, its exact price in minor units and every feature's value (AIV-P5-040); editing a draft (`/ops/billing/plans/[planId]/edit`, AIV-P5-077) writes `plan.edited` with the reason and only the changed values before and after; putting a draft on sale writes `plan.put_on_sale` with the reason and the status before and after. A plan on sale never changes (the database refuses it), and the pages are not found while the pilot runs. Starting a workspace subscription (`/ops/billing/new`, AIV-P5-028) writes `subscription.created` with the subscription as target, the workspace's opaque id, the plan, members, period, start day, VAT rate and the exact total in minor units; the server makes the amount from the plan, never from the request, and confirming twice creates once. Giving a candidate account complimentary Plus writes `subscription.complimentary_granted` with the account id as target, the last day of Plus and the reason as note; the console names the account by its id, never by a name or an email. The page is not found while the pilot runs.

**Audit log** (`/ops/audit`, AIV-P2-054) lists the platform log newest first, 10 a page with "Next page" (the browser's back button returns), through `audit.listPlatformEntries` only. Each row is one height (AIV-P1-728): the day and time in UTC, the operator's display name (never an email; "Name not set" when the identity user has none), the action as a chip with an icon, the target (a workspace by the start of its id, a link) and the change in one line ("— No change", the one change, or "6 fields"). The row's arrow opens its details: the reason, the whole record id (never a candidate account's) and the values before and after. Filters are a form whose values go in the URL: an action key, an operator's opaque user id, a target id (a workspace's id finds every entry that names it too, AIV-P2-245) and UTC days (`from` and `to`, both included), never a name or email; an empty or invalid value is dropped from the URL. The operator filter lists who acted in the newest 500 entries (a recorded shortcut). While the pilot runs, and for a role that does not see plans and prices, a plan, subscription, invoice, finance, billing details, trial extension or VAT entry shows who did what and when, without its reason and values (no price shows in the pilot, ADR-023 point 1); the log keeps them. Reading the log is not itself audited.

## Correction requests

The same queue lists **Correct my data** requests (AIV-P5-061). A candidate with an account asks from My applications and confirms through a link emailed to them (once, within 14 days). Each row shows the request, "Candidate · …abc" (the end of the account id), how many workspaces hold the data, the status and the due date (30 days after asking). You never see an email or what the candidate wrote.

| Status                     | What it means                                                                                         | What you do                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Waiting for identity check | The link has not been used                                                                            | Nothing                                                                                       |
| Identity verified          | The candidate confirmed                                                                               | **Send to the workspaces**                                                                    |
| With the workspace         | Sent; each workspace's owner and admins are told in the bell and see it under Settings, Data requests | The row's arrow names the workspaces still waiting. **Close request** if one cannot finish it |
| Closed                     | An operator closed a correction no workspace would finish; the candidate is not told                  | Nothing                                                                                       |
| Done                       | Every workspace marked it done, or none holds the data any more; the candidate is emailed             | Nothing                                                                                       |
| Not confirmed in time      | Not confirmed in 14 days                                                                              | Nothing: the candidate can ask again                                                          |

Console search and the home counts cover deletion requests only.

There is no **Export my data** request. The export file (AIV-P5-071, #1391) is closed as not planned: until it is reopened, a copy of someone's data is made by hand when they ask through the Contact page. Answer by the legal deadline; nothing in the console tracks it.

## Deletion requests

**Privacy requests** (`/ops/privacy`, Owners and Admins, AIV-P1-404) lists every workspace's deletion requests: opaque ids and times only, never a name, email or phone. Each is due 30 days after it was asked; a request not done after that reads "Overdue", and the console home counts the open and overdue ones. From 25 days it reads "Due soon". Each row shows its age and how many of its workspaces are done; a "Delete my account and data" request that reaches several records is one row. A request whose erasure is approved reads "In progress" and has no status to change. Finished and closed requests are listed under **Finished**. Check the queue every working day.

1. For a request that nobody has approved, press **Delete my data**. The preview says what goes, what is kept and what is not deleted yet. **Delete across N workspaces** approves it in each workspace, which starts the erasure: it cannot be undone. The candidate's own Credalent account, portfolio and Plus subscription stay: only they can delete those. It works for a suspended workspace too. The approval is in the platform audit log and each workspace's, by ids only.
2. The request then reads "In progress", and "Done" when every module has reported. Nobody can set "Done" by hand. A request made with "Delete my account and data" is already approved and does the same by itself.
3. If it says the deletion started in some workspaces but not in all, confirm again: only the rest are started.
4. A request still "In progress" an hour after it started shows **Run again**. Fix the cause first (the worker's log names the module that failed), then press it: the modules that reported are not repeated, and both audit logs record it. If the event is under **Parked events**, send it again there instead.
5. If the data was deleted by hand, or the candidate took the request back, press **Close request**, pick which, and give a reason. It erases nothing and the request reads "Closed", never "Done". Put no name, email or phone in the reason: it is kept in the workspace's audit note, which only an erasure deletes. After "Withdrawn by the candidate" the workspace can email them again. A candidate whose request is closed can ask again, and it is a new request with a new due date.
6. **Change status** only records that somebody is looking at a request. Say what is being done, with no name, email or phone.

A request marked "Done" by hand before this (28 Dec 2026) with nothing erased reads "Open" again, and "Overdue" past its date: approve or close it.

### Finding a request's records (owner)

The **Request** id in a row's details is the request's own `id`, or, for a row that covers several records, the `account_request_id` they share. Each record is one row of `candidates.deletion_request`, in its workspace; its own `id` is the `requestId` of its `PersonErasureRequested.v1` message. The table forces row-level security, so a query sees nothing until `app.workspace_id` is set, for the table's owner too. Run this as the app or migrator role with the id in place of `<id>`; it prints opaque ids only:

```sql
do $$
declare w uuid; r record;
begin
  for w in select workspace_id from workspaces.directory loop
    perform set_config('app.workspace_id', w::text, true);
    for r in select id, candidate_id from candidates.deletion_request
             where id = '<id>' or account_request_id = '<id>' loop
      raise notice 'workspace % request % person %', w, r.id, r.candidate_id;
    end loop;
  end loop;
end $$;
```

### Deleting a real person's data by hand on dev (owner)

Dev may hold real candidates (AIV-P1-460), so AGENTS.md 1.9 applies there. A deletion request reaches dev through the candidate's signed delete-data link and emailed code, and is recorded in `candidates.deletion_request` under the candidate's workspace with the audit entry `candidate.deletion_requested`. The console shows the request id only: read the person's opaque id with the query above, never by name in a ticket or chat. An operator approves it there as in any environment. What the erasure does not reach yet (assistant conversations, imported sheet rows and stored copies of evidence request and interview emails, [ADR-002](../adr/ADR-002-repository-layout.md) point 8) the owner deletes by hand, noting the date on the ticket by opaque id only (shortcut: that hand erasure is not audited; upgrade by giving those modules an erasure participant). Nothing about the person is written to an issue, PR or log.

## Job requests from the website (`/ops/requests`)

What a visitor sends with "Tell us the role you need" is emailed to the team inbox and listed here. An Owner, Admin or Sales operator marks it handled, or declines it with a note that is kept in the audit log. A request is deleted 180 days after it arrived, by the worker's daily pass, whatever its state: 180 days is the ticket's proposal and awaits the owner's confirmation. The team email's own record is not deleted by it. Where sending is off the website's form fails and nothing is listed.

## Parked events

**Parked events** (`/ops/events`, Owners and Admins, AIV-P1-425) lists events the relay stopped trying to send: workspace, event type, reason and time, never a payload. Fix the cause first ("no queue for event type" needs the queue; "send refused" needs the Service Bus permission or message fixed), then **Send again**. Who sent it again is written to both audit logs with the parked reason.

## Invoices

Tax invoices to workspaces (AIV-P5-046 to AIV-P5-051, AIV-P5-053, AIV-P5-069, [ADR-032](../adr/ADR-032-workspace-tax-invoices.md)). Not found while `PILOT_MODE` is on.

1. **Once:** fill in **Finance settings** (`/ops/billing/settings`): legal name, address, TRN, bank account and the email customers ask at. Nothing can be sent before. Real values are typed there only, never in the repository.
2. **Per customer:** open the workspace's **Subscription** tab and add its **Billing details**: who is billed, their country, their TRN or tax number and who gets the email. Only countries on the **Countries and VAT** list whose first rate has started can be chosen.
3. **Each month** the worker makes a draft when a month of the subscription starts. A month that was missed is not caught up: use **Create an invoice** and type its lines.
4. **Check the draft and send it.** It gets its number then. **Undo** works for 30 seconds. After that, correct it with a **credit note**.
5. **When the money arrives,** use **Mark as paid** with the day and the bank's reference. It cannot be undone.

Where `OUTBOUND` is off, no email leaves: download the PDF and send it yourself. When a draft fails, the worker logs `credalent.billing.drafts_failed` with a count and tries again on its next pass; look first for a plan with no price or a missing VAT rate.

**Countries and VAT** (a card in **Master data**, `/ops/billing/countries`, Owners, AIV-P5-074) lists each country customers are billed in, with its VAT today, any change still to come and who changed what. **Add a country**, **New rate** and **Retire** each show a preview and need a reason of at least 10 characters. Every save is a new version: nothing is edited or deleted, a new rate starts after today, and an invoice already sent keeps the rate it was sent with. The UAE at 5% is the only country at the start.

**An invoice to a reverse-charge country cannot be sent yet.** The legal sentence it must carry waits for the tax adviser (#1363). The draft shows where it goes, and the server refuses to send it or to make its PDF.

## Transactions

`/ops/billing/transactions` (AIV-P2-246, Owners, menu **Subscription > Transactions**) lists what was billed, credited and paid, newest first, 10 a page. Read-only: a mistake is corrected with a credit note on the invoice. Not found while `PILOT_MODE` is on. There is no download.

| Row         | When                   | Date           | Number or reference                         | Amount (incl. VAT)  |
| ----------- | ---------------------- | -------------- | ------------------------------------------- | ------------------- |
| Invoice     | sent or paid           | the day issued | its number                                  | its total           |
| Credit note | issued                 | the day issued | its number and the invoice's                | its total, negative |
| Payment     | an invoice marked paid | the day paid   | the bank's reference and the invoice number | see below           |

The amount paid is not stored and there are no part payments, so a payment is the invoice total minus the credit notes issued on or before the paid date. A draft, including one whose send was undone, is not listed. A subscription with a numbered invoice cannot be deleted, so no issued invoice is hidden by a deletion.

Filters (dates as Gulf days, type, company) are in the address; with none, the page shows the current month. One date alone takes the rest of its month, and two the wrong way round are swapped. A type with nothing in a period that has other events says so. The totals **Invoiced**, **Credited** and **Paid** follow the dates and company, not the type, and read "Not yet available" for a period with nothing in it. Candidate Plus payments are not stored, so they are not listed. These totals come from invoices and are not expected to match the Business pages, which work from subscription terms.

## Scoring quality by workspace (`/ops/quality`, AIV-P5-024)

Aggregates only: no candidate, competency, score or reason. Months are Gulf calendar months, and "this month" is the month so far. A figure from fewer than 5 views or decisions reads "Too few to show" and never flags anyone.

- **Calibration agreement:** "Agree" out of all calibration views recorded in the month. A view counts once a person confirmed it, including an unchanged AI draft. A view changed later moves to the month of the change, so an earlier month can shift; an erased candidate's views go with them.
- **Ranking overridden:** out of the decisions recorded in the month, those that advanced a candidate while a higher-ranked one in the same decision pack was held or not advanced. No rank is stored at decision time: the order is that of the backed score, then "up to", kept when each candidate joined the pack (two with nothing backed count as tied). A higher-ranked candidate who was never put in the pack is not seen. A hold decided later counts as the later decision.
- **Since last month:** the change in agreement, in points.
- **Authorship disputes:** "Not yet available" until there is a dispute flow.
- **Status:** "Below the alert line" when agreement is under its line or overrides are over theirs. Offer help by hand; nothing on the page contacts a workspace or changes a score, rubric or ranking.
- **Alert lines:** 70% agreement, 25% overrides and 2 disputes a month to start with (the last is stored but not checked). Owners, Admins and Support and quality may change them ("Change alert lines", with a reason); the audit log keeps who, the values before and after, and why.

## Model change log (`/ops/quality`)

When a release changes how scoring behaves, an operator who may run quality work writes one entry under "Add a change": the version (`YYYY.MM`), the release day, one plain sentence for everyone and, if useful, the prompt versions it covers. "Correct" replaces a sentence with a reason; the audit log keeps the earlier one. Entries are never deleted and change no score.

## System health (`/ops/health`)

Owners and admins see it (the same right as parked events). Every figure is a count over the last 7 days, read per workspace and summed.

| Line                          | Where it comes from                                                                                                                                          | When it is not "Operational"                                                                                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Candidate site, Recruiter app | The app's readiness probe (`/api/ready`; one deployment serves both).                                                                                        | They never read "Down" here: while the database does not answer, this page is the maintenance page.                                                                                                                                                       |
| CV reading and import         | CV parses asked for in the last 7 days: parsed against failed (a parse pending over 20 minutes counts as failed).                                            | "Degraded" above 10% failed; "Down" when none succeeded.                                                                                                                                                                                                  |
| Evidence checks               | Two signals, the worse one shown: mapping runs against mapping failures (`failed` only, not refused or over budget), and document reads against failed ones. | The same two limits.                                                                                                                                                                                                                                      |
| Email sending                 | The send log. "Delivered" is sent with no failure or bounce reported since.                                                                                  | "Down" when nothing got through; "Degraded: emails not going out" when an email due over 30 minutes ago is still queued or sending; "emails failing" above 10% failed; "one sender" when a workspace bounced over 3%; "emails bouncing" above 3% overall. |
| Payments                      | Nothing records attempted and failed payments yet.                                                                                                           | Always "Not yet available".                                                                                                                                                                                                                               |

A line, or a sender, with fewer than 5 finished attempts says nothing (an email not going out still shows). Percentages are compared as shown, to one decimal. A suspended workspace's work, waiting emails and reminders are left out: they wait on purpose.

Limits of these figures:

- "Down" means no success in 7 days, so old failures with nothing since still read "Down".
- A failed mapping that later succeeded, and a failed re-read of a CV, count as successes: only the outcome now is kept.
- A repository read has no failed state: a broken one shows only as waiting.
- Broken outbound link reading is not shown: a link read never ends failed, only "read" or "not reachable".
- In "Evidence checks", fewer than 5 reads or mappings that all failed sit behind the other signal when that one is healthy.
- A queued or sending email counts at any age. One orphaned "sending" row keeps "Email sending" degraded until someone clears it, and held rows released by reactivating a workspace can read as stuck until they drain.
- A suspended workspace's emails that are still sent while suspended (invoices, account and operator messages) are left out of the stuck check.
- Reminders are counted even when outbound email is off.

Waiting work: CVs not yet read, and repository, document and link reads still pending (not those the GitHub reader app could not do). CVs waiting for the next day's AI budget are counted apart, with no estimate. The estimate is the waiting count at the rate of the last 15 minutes, and is left out below 5 finished in that time. Reminders are the evidence request reminders still due today (Gulf time).

The worker's own probe is not reachable from the web app. When the worker stops: CVs wait and after 20 minutes count as failed; emails still queued after 30 minutes degrade "Email sending"; repository, document and link reads stay waiting and "Evidence checks" keeps its last 7 days' state; reminders are not queued, so nothing here shows them.
