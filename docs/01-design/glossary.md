# Glossary: one name per thing

Every user-facing string in `packages/i18n/messages/en.json` follows this table. The banned words are enforced by the copy lint ([`packages/i18n/test/copy.test.ts`](../../packages/i18n/test/copy.test.ts), data in `packages/i18n/src/bannedWords.json`, exceptions with a reason in `copyAllow.json`); to ban another word, add one line there. The voice rules are in [DESIGN.md](../../DESIGN.md#voice).

## Things

| Say                 | Never say                                 | Notes                                                                                                                                                                                                            |
| ------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| scoring guide       | rubric                                    | The `/rubric` route and `rubric` keys are code names and stay.                                                                                                                                                   |
| competency          | skill (for the job's needs)               | Decided as a pilot recruiter: the scoring guide, the ranking columns and the scorecard already say competency, so one word on every screen. "Skill" stays only for the skills a candidate lists on their own CV. |
| evidence            | proof                                     | Evidence is the noun. "Ask for evidence" and "Request evidence" are the verbs. "Proven" is a trust word and is settled by the verified wording (AIV-P1-323).                                                     |
| Add CVs             | Import candidates, Add candidates         | One action: bring candidates in.                                                                                                                                                                                 |
| Request evidence    | Ask for proof                             | Asking a candidate for more evidence. A reminder about a request already sent is "Send a reminder".                                                                                                              |
| Invite to interview | Choose for interview                      | The candidate is the one invited.                                                                                                                                                                                |
| Needs evidence      | Needs more evidence                       | The suggestion and the Inbox view use one phrase.                                                                                                                                                                |
| retire              | delete (master data)                      | The operator console retires entries; nothing is deleted. Label "Retire", archive icon, message "retired".                                                                                                       |
| job family          | jobs we cover                             | The marketing nav and coverage list.                                                                                                                                                                             |
| Create workspace    | Create your workspace, Create a workspace | Recruiter site, one label on every button and link.                                                                                                                                                              |
| Create free account | Create account, Create your free account  | Candidate site, one label on every button and link.                                                                                                                                                              |

## Punctuation

- Curly quotes and apostrophes only: “like this” and don’t. Straight ones fail the lint (ICU escapes and tag attributes are not copy).
- Oxford comma: always in a list of three or more ("jobs, candidates, and evidence"). The lint does not check this, since a rule for it would guess.
