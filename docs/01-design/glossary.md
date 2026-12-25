# Glossary: one name per thing

Every user-facing string in `packages/i18n/messages/en.json` follows this table. The banned words are enforced by the copy lint ([`packages/i18n/test/copy.test.ts`](../../packages/i18n/test/copy.test.ts), data in `packages/i18n/src/bannedWords.json`, exceptions with a reason in `copyAllow.json`); to ban another word, add one line there. The voice rules are in [DESIGN.md](../../DESIGN.md#voice).

## Things

| Say                                | Never say                                | Notes                                                                                                                                                                                                                                                                                          |
| ---------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| scoring guide                      | rubric                                   | The `/rubric` route and `rubric` keys are code names and stay.                                                                                                                                                                                                                                 |
| competency                         | skill (for a competency)                 | An area of work the job needs, scored from evidence. A skill is its own thing since epic #1601 (below): never call a competency a skill.                                                                                                                                                       |
| evidence                           | proof                                    | Evidence is the noun; the action is "Request evidence" (Desk: "Request evidence from 3"). Two trust words only: "Inspected" (we looked at the source) and "Verified" (a second, independent source confirmed it); a score is "backed", never "proven" (AIV-P1-323, enforced by the copy lint). |
| Add CVs                            | Import candidates, Add candidates        | One action: bring candidates in.                                                                                                                                                                                                                                                               |
| Request evidence                   | Ask for proof                            | Asking a candidate for more evidence. A reminder about a request already sent is "Send a reminder".                                                                                                                                                                                            |
| Choose for interview               | Invite to interview                      | It marks the person as chosen and invites nobody; a booked interview's invitation is its own step (AIV-P1-689).                                                                                                                                                                                |
| Needs evidence                     | Needs more evidence                      | The suggestion and the Inbox view use one phrase.                                                                                                                                                                                                                                              |
| retire                             | delete (master data)                     | The operator console retires entries; nothing is deleted. Label "Retire", archive icon, message "retired".                                                                                                                                                                                     |
| job family                         | jobs we cover                            | The marketing nav and coverage list.                                                                                                                                                                                                                                                           |
| Create workspace                   | Create a new workspace                   | Recruiter buttons say "Create workspace". The sign-in page link says "Create a workspace", and the branded sign-up page (AIV-P1-349, from its artboard) says "Create your workspace".                                                                                                          |
| Create free account                | Create your free account                 | Candidate sign-up buttons and title, and the signed-out header link, beside "Sign in" (AIV-P1-348).                                                                                                                                                                                            |
| 68 of 100, up to 84 if claims hold | 68%, 68% match, 68% best, evidence score | One notation for a score on every page (AIV-P1-328), from `formatScore` and the shared `ScoreWithUncertainty`: in full "68 of 100 backed by evidence · up to 84 if claims hold". A share (verified, weight) stays a percentage.                                                                |
| Round 1, Round 2                   | structured screen, round type            | A round shows its number, then its plan name when it has one ("Round 2, Technical"); AIV-P1-165 §12.                                                                                                                                                                                           |
| Start video interview              | Start live view                          | The scorecard's link to the live page, for a video round only (owner, AIV-P2-095).                                                                                                                                                                                                             |
| industry kit                       | industry pack, domain pack               | The operator console's job-family templates (AIV-P1-328, D-31). "Pack" is only the decision pack.                                                                                                                                                                                              |

## Skills and evidence (epic #1601)

| Term                                 | Meaning                                                                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| competency                           | An area of work a job needs, with a weight and a level needed.                                                                |
| platform competency                  | A reusable competency in master data that job types take as defaults.                                                         |
| indicator                            | A short line on what a reviewer sees in work at the level needed; never changes a score.                                      |
| negative indicator                   | What a reviewer does not see, or what suggests the level is overstated; a workspace can add one, never remove the platform's. |
| code anchor                          | "What each level looks like in code": the statements for levels 1, 3 and 5 a code reading is read against.                    |
| skill                                | A named ability in master data or the workspace library, required under one or more competencies.                             |
| alias                                | Another name for a skill; one shared by two skills is ambiguous and reads "Unresolved".                                       |
| skill link                           | A skill placed under a competency, with an importance and a role (fundamental or supporting).                                 |
| skill requirement                    | A skill the scoring guide asks for, with a level needed, mandatory or desirable.                                              |
| evidence mapping                     | Tying cited evidence to a competency or skill at a level.                                                                     |
| job family                           | A group of job types.                                                                                                         |
| job type                             | The kind of job (a role in a job family) that seeds default competencies.                                                     |
| Other job                            | The fallback job type: a job no other type fits is drafted from its description alone.                                        |
| master data                          | The platform's catalogue of job types, competencies, skills and industry kits, changed by operators.                          |
| base catalogue                       | The job types, competencies and skills published with the product.                                                            |
| seniority track                      | "Individual contributor" or "Management", each with its own levels; never ranks anyone.                                       |
| proficiency level                    | 1 to 5: Foundation, Developing, Proficient, Advanced, Expert, shown as "Advanced (4 of 5)".                                   |
| level needed                         | The proficiency level the job asks of a competency or skill.                                                                  |
| lifecycle state                      | Draft, Published, Deprecated or Archived.                                                                                     |
| skill review queue                   | Proposed skill names waiting for an operator to approve, merge or reject.                                                     |
| workspace library                    | The workspace's own and adjusted definitions, private to it.                                                                  |
| job template                         | A saved set of competencies and skills to start a job from.                                                                   |
| claim                                | Something said with nothing to inspect; counts zero in a backed score.                                                        |
| backed                               | Resting on cited work, not on a claim.                                                                                        |
| scoring policy                       | The version of the scoring rules a stored result was made with (3 has the skill score).                                       |
| skill score                          | A second score over the job's required skills, never added to the competency score.                                           |
| skill gap                            | A required skill with nothing proven at the level needed, or evidence that disagrees (PR #1894).                              |
| Not mentioned                        | Gap state (PR #1894): nothing on file names the skill.                                                                        |
| Claimed only, nothing to inspect     | Gap state (PR #1894): a claim alone.                                                                                          |
| Requested                            | Gap state (PR #1894): asked for, not yet sent in.                                                                             |
| Submitted, not yet assessed          | Gap state (PR #1894): sent in, not yet read.                                                                                  |
| Supported by evidence                | Gap state (PR #1894): cited work shows a level.                                                                               |
| Verified by a second source          | Gap state (PR #1894): an independent source confirms the level shown.                                                         |
| Not assessed / insufficient evidence | Gap state (PR #1894): something is on file or was asked, and it shows no level.                                               |
| Contradicted                         | Gap state (PR #1894): sources disagree.                                                                                       |
| code reading                         | "AI reading of code": levels read from the candidate's own files, at most Medium, not a verified result.                      |
| Take-home exercise, Test result      | What a request can ask for, stored as source kind `assessment`.                                                               |
| Portfolio                            | Source kind `portfolio`: the candidate's own work, authorship not confirmed.                                                  |
| Certificate                          | Source kind `certification`: a claim until the issuer confirms it.                                                            |
| work-sample review                   | A person's rating of a work sample, resting on a quoted passage of the answer; at most Medium.                                |

## Punctuation

- Curly quotes and apostrophes only: “like this” and don’t. Straight ones fail the lint (ICU escapes and tag attributes are not copy).
- Oxford comma: always in a list of three or more ("jobs, candidates, and evidence"). The lint does not check this, since a rule for it would guess.
