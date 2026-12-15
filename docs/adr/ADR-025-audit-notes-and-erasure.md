# ADR-025: Audit notes about a person live in a deletable side table

- **Status:** Proposed, 15 Dec 2026 (recommended option b; owner to accept on #1229). Option (b) is built in AIV-P1-407 so erasure (AIV-P1-406) has something to delete; the owner may still choose (a) before the pilot, which would replace the side table's plain text with ciphertext and change nothing else here.
- **Ticket:** AIV-P1-407 (#1229), epic AIV-P1-E18 (#1153). Covers finding Z-08 of the 8 Dec 2026 audit.
- **Amends:** [AGENTS.md](../../AGENTS.md) 1.2 (personal text in the audit log) and 3.6 (the audit log is append-only, except a note's text).

## Context

`audit.entry` is append-only for every role: `REVOKE UPDATE, DELETE, TRUNCATE` from `aivera_app`, and triggers that raise on any change, enabled `ALWAYS` (migrations `0001_append_only`, `0002_always_triggers`). That is what makes it evidence of who decided what. But entries carry free-text notes written by people: each candidate's decision reason, a rename's reason, an archive's reason, a hire's reason. Those reasons are about a candidate and can hold their name or facts about them. A candidate's deletion request (PDPL and GDPR-style erasure, AGENTS.md 1.9) cannot be honoured while that text sits in rows no one may delete.

## Options

- **(a) Crypto-shredding.** A data key per person (envelope-encrypted, key in Key Vault) encrypts the note; erasure destroys the key. Tamper-evident and the entry never changes, but every audit write and read needs Key Vault, a key per person per workspace, and key rotation; local and CI runs need a fake vault.
- **(b) A deletable side table.** `audit.note (id, workspace_id, person_id, text)` holds a note about a person; the entry holds `note_id` and no text. Erasure deletes the person's rows. Plain PostgreSQL, row-level security like every workspace table, no new infrastructure.
- **(c) Keep notes, ban personal text.** Not enforceable: a reason is written by a person in their own words.

## Decision

Option (b), the ticket's recommendation: the simplest that meets erasure, with no tamper-evidence needed on the note itself (the entry's actor, time, action and ids stay tamper-proof).

1. **Which notes go to the side table.** `record` stores the note in `audit.note` when the entry is about a person: its subject is a `candidate`, or its `after.candidateId` names one (`personOf` in `modules/audit/src/domain/entry.ts`). That covers every writer of a person's reason (decisions, hires, renames, archives, score changes, deletion requests) without each writer choosing; the required-note writers whose subject is another record pass the person in `after.candidateId` (`application.stage_changed` from intake's people and decisions paths, `evidence.level_changed`, `evidence.contradiction_resolved`). Every other note (a job's close reason, an operator's reason, a pack-results recipient) stays in `audit.entry.note`.
2. **The entry stays append-only.** It references the note by `note_id` with no foreign key, so the note can go while the entry cannot change. `entry_note_check` accepts a note in either place (`NOT VALID`, as every change to it). The append-only triggers and the REVOKE on `audit.entry` are untouched.
3. **The side table** has `workspace_id`, `ENABLE` + `FORCE ROW LEVEL SECURITY` with the tenant policy, and `aivera_app` may insert, read and delete, never update or truncate (migration `0083_note`).
4. **Reads.** `listFor`, `listForJob` and `listOperatorEntries` join the note. An entry whose note row is gone returns `note: null` and `noteRemoved: true`; the audit trail CSV shows "Removed on request".
5. **Erasure.** The audit module's erasure participant (`personErasure` from `@credalent/audit/composition`, AIV-P1-406) deletes the person's notes in the erasure job's transaction.
6. **No personal text outside the note.** `record` refuses a `before` or `after` key that names free text or a person (`PERSONAL_KEY`: a key ending in `Name`, `Email`, `Phone` or `Address`, such as `displayName`, or the key email, phone, address, note, comment, message, body or text; a bare `name` is a workspace's), so a new writer cannot route around the side table. `rubric.returned` moved its reason from `after.note` to the note.

## What stays, and why (legal basis)

The entry itself (actor, time, action, the person's opaque id, ids and numbers in `before` and `after`) stays after erasure: it records that a hiring decision was made, by whom and when, which the workspace (the controller) needs to defend that decision and to show a person made it (AGENTS.md 1.5). It holds no text about the person, and once the person's records are erased the opaque id no longer leads to them. This is the legal-obligation and legal-claims basis for keeping records of hiring decisions; the owner confirms it when accepting this ADR. Pack-results emails already sent stay outside our reach (AGENTS.md 1.2 exception).

## Consequences

- Entries written before `0083_note` keep their note in `audit.entry.note`; they cannot be changed, so a deletion cannot remove those (shortcut in `modules/audit/README.md`). The pilot tenant starts empty.
- A note about a person that a writer puts on a subject other than `candidate`, without `after.candidateId`, stays in the entry. Every writer of a person's free-text reason passes it today; shortcut: two writers with a fixed note and no person (`application.stage_changed` from the candidate's own withdrawal, "Withdrawn by the candidate", and the demo seed's "Demo seed") keep it in the entry, as it says nothing about the person; give them `after.candidateId` if either ever takes free text.
- Option (a) can replace (b) later without changing the entry: encrypt `audit.note.text` and destroy keys instead of deleting rows.
