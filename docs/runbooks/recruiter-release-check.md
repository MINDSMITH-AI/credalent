# Recruiter release check

One fixed walk through the recruiter app after a release to dev and before it is promoted to test (AIV-P1-801). The QA of 12 December 2026 and of 1 January 2027 each found faults the other had missed, because each walked different people. This check uses the **same awkward cases every time**, so a fault that returns is seen.

Run it on dev in Chrome, signed in as the workspace owner. The owner signs in; an agent never types a password. It takes one new job and the job with the hired person. Write the result of every step as **pass**, **fail** or **not tested**, never blank. Test is promoted only after the owner has read that report ([release](release.md)).

## What may not be emailed

Dev sends real email. Before each Send, read the address on the card.

- **Only addresses ending in `@example.com`** may receive anything: evidence requests, client links, results, decisions, invitations.
- **Never book or move an interview while the only interviewer is a real person:** the calendar invitation goes to their own mailbox. Invite a second interviewer with an `@example.com` address first, or write "not tested".
- **Never send a decision, a message or a results email** on a job that holds real people. Open the preview, read it, press Cancel.
- Never put a real person's name, email or CV in a screenshot, an issue or the report. The made-up people are in [personas](../00-product/personas.md).

## The cases

Make the CVs new each time, from made-up people, as PDF files. "Keep" means the case stays on dev from one run to the next.

| Case                    | How to have it                                                                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A hired person          | Keep. On the job with the 30 December 2026 hire. Nothing on that job is changed or sent                                                                                     |
| A merged person         | Keep, same job: someone who reads "1 merged" and has answered an evidence request. A merge made before AIV-P1-799 reached dev is not repaired: undo it and merge again once |
| 11 competencies         | Keep: the same job's scoring guide has 11                                                                                                                                   |
| A CV in different words | New: it says "Ran 48 discovery interviews with merchants" where the guide says "Customer discovery"                                                                         |
| A CV with no name       | New: the first line is a job title, and no line is a name. Also add one whose first line **is** the name                                                                    |
| A failed interview      | New: one competency rated "Not shown", one "Partly shown", "Do not recommend"                                                                                               |
| A closed job            | The new job, closed at the end                                                                                                                                              |

## The walk

Look at each screen at 1512 px and at 1280 px, in the light and the dark theme. At every screen, compare what it says about a person with what the last screen said.

| #   | Do                                                                                                | It must show                                                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Hired person:** open Candidates, Interviews, Evidence, My desk, Value, the pack and the profile | "Hired" everywhere. No next round, no "Not asked yet", and the same number of hires on My desk, Value and Candidates                                                            |
| 2   | **Merged person:** open Evidence and the profile                                                  | The answered request on both. "Replied" counts it                                                                                                                               |
| 3   | **11 competencies:** open the ranking, rows closed, then one open                                 | "N of 11", Main evidence gap and Stage in full, no sideways scroll. Closed rows are one height. The row's menu opens over the details, and each item can be pressed             |
| 4   | Add a job from a pasted description, then draft the guide                                         | The draft comes back, or the error is where you are looking. "Lines not used" names no line that became a competency. Nothing is filled in that the description does not say    |
| 5   | Approve the guide                                                                                 | The reason is empty until you type it. The card says whether the job is listed publicly: keep it off                                                                            |
| 6   | Add the CVs, and one file that is not a CV                                                        | The ready count and the button agree. After adding, only the refused file is counted as not used                                                                                |
| 7   | **CV in different words:** open the Inbox                                                         | "Customer discovery" is not called missing. The first check never says more than the full assessment then shows                                                                 |
| 8   | **CV with no name:** open the Inbox, the ranking and the profile                                  | One label on all three, and what to do next. After the name is typed, a way to assess. The CV whose first line is the name has it                                               |
| 9   | "Assess all", then open each profile                                                              | The button is not under the assistant's. Every skill and language in the CV is claimed, scored or listed as not scored: none is silently gone                                   |
| 10  | Ask one person for evidence, by link                                                              | "Sent by link" at once, no "Draft" left. The AI's question does not say "client" on an in-house job                                                                             |
| 11  | Choose someone for interview                                                                      | The reason is empty. The interview has no time: leave it so                                                                                                                     |
| 12  | **Failed interview:** fill in the scorecard, choose the recommendation and press Submit at once   | The press opens the card, even while the draft saves. The score after submitting reads "Projection", and "Observed" only once submitted                                         |
| 13  | Open the ranking, the profile and the pack again                                                  | "Not shown" took its claim away. Nothing says that only inspected work counts where points are an interviewer's                                                                 |
| 14  | Open Decision, "Send the shortlist"                                                               | "Do not recommend" beside that person, who can still be chosen. No red error before a field is left                                                                             |
| 15  | "Preview as", then send to an `@example.com` address and open the link in a private window        | The two pages are the same: every score, "up to" figure, finding ("partly shown" too) and button. Nothing is "being prepared". The email preview's job title is on its own line |
| 16  | Answer on the client's page, then record the decisions                                            | The client's answer stays on the pack after the decision. Each decision needs a reason. The step reads "Done" only when nobody is undecided                                     |
| 17  | **Closed job:** close it, then open each of its pages and a profile from it                       | The reason is empty. Each page says the job is closed. No action looks possible and then does nothing. The client link is dead and shows no one                                 |
| 18  | Settings, Team, Roles; then Value                                                                 | The breadcrumb ends in "Roles". The chart's card is no taller than its bars                                                                                                     |

## After the walk

1. Report each step, and every finding number the release claims to fix, as fixed, not fixed or not tested.
2. A new fault gets a ticket before the promotion, with the step number. If this walk could not have found it, add the case or the step here in the same PR as its fix.
3. Leave the new job closed and unlisted, and write its name in the report.

Not covered: booking an interview, Rounds 2 and 3, the live task, hiring owners and interviewers signed in, agency mode, public apply, Arabic, a screen reader, and a phone.
