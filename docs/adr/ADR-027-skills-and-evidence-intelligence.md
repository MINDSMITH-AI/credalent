# ADR-027: Skills and evidence intelligence

- **Status:** Proposed, 25 Dec 2026: it records what is built; the owner signs it off (AIV-P1-565). The dated decisions below are the owner's.
- **Ticket:** AIV-P1-565, closing epic AIV-P1-E22 (#1601)
- **Builds on:** [ADR-013](ADR-013-catalogue-in-the-database.md), whose amendments of 16 to 25 Dec 2026 hold the details of proficiency levels, skills, the workspace library, rubric skill requirements, platform competencies and the fallback job type; [ADR-005](ADR-005-workspace-tenancy.md); [ADR-006](ADR-006-ai-on-azure-foundry.md); [ADR-015](ADR-015-python-ai-service.md).

## Context

A job's competencies say what work it needs. They do not say which skills, at what level, or what in a candidate's evidence shows each. The epic adds skills as master data, lets a workspace add its own, scores skills beside competencies, takes in more kinds of evidence and, for jobs that ask, reads the candidate's own code. Each could change who is ranked where, so the rules of AGENTS.md 1.5 to 1.8 apply.

## Decision

1. **Skills are versioned master data.** A skill, its aliases and its links to competencies are rows of a catalogue version in `jobs`; a published version never changes (ADR-013 point 4). Only an operator publishes one. A name the assistant proposes waits in the review queue and is never a skill until then.
2. **The workspace library is workspace-owned and RLS-protected.** `jobs.workspace_library`, `jobs.library_definition` and `jobs.role_template` carry `workspace_id`, a tenant policy and `FORCE ROW LEVEL SECURITY`. A workspace adds to or overrides the platform's definitions for itself, never writes the catalogue, and cannot remove a platform negative indicator.
3. **Lifecycle.** A catalogue entry is `draft` (not offered), `published`, `deprecated` (still valid, with a warning) or `archived` (hidden, kept for history; restored only to `draft`, AIV-P2-244, ADR-013). Nothing published is deleted.
4. **Seniority has two tracks,** individual contributor and management, each with its own levels, held in code. It shapes the draft's proposed levels and is never read by ranking. Job families group job types.
5. **Skill requirements are pinned on approval.** A rubric version lists skills with a level needed (1 to 5: Foundation, Developing, Proficient, Advanced, Expert), mandatory or desirable and an optional weight, and keeps a snapshot of them when approved.
6. **Two scores, never combined.** The competency score and the skill score are computed and shown separately and never added or averaged. A claim counts zero in both and only widens "up to". In the skill score, work from a `document` source that no second source confirms is a claim and counts zero; other submitted work that is not confirmed counts as at most Medium. Ranking orders by the competency score unless the reader sorts the skill column.
7. **Scoring policy version.** A stored assessment carries `policy_version`; 3 is the one with the skill score. Old rows are never rewritten: the next assessment, which a worker event can start on its own, adds a new audited row.
8. **Evidence kinds.** `assessment`, `portfolio` and `certification` join the source kinds, each with a fixed limit. All are the candidate's own upload: assessment and portfolio at most Medium, a certificate at most Supporting and a claim; an issuer's confirmation, recorded by a person, is one source and never "verified". A person may review a work sample into evidence.
9. **The code reading is an AI reading.** It runs only for a job a person turned it on for (off by default), reads the candidate's own files of matched repositories, cites lines that are checked in TypeScript, and is stored Candidate-submitted at **at most Medium**. It is not a verification and no second source is implied.
10. **Fallback job type.** A job no job type fits is drafted by "Other job" (`other_role`) from its description.

## Owner decisions

- **6 Dec 2026:** candidates' code is read only for jobs marked as needing it.
- **25 Dec 2026:** the fallback job type, option (a).
- **25 Dec 2026:** no live AI eval for this epic's new tasks, because of cost. Their recorded eval answers are written by hand.
- **25 Dec 2026:** #340 and #746 move to later ideas (#1632).

## Consequences

- **The model is not proven for the new tasks.** `evidence.mapToSkill`, `evidence.readCode` and the code-citing `assessment.suggestQuestions` cases, among others, replay hand-written answers. A green eval proves the gates (schema, citations, caps, injection handling) and not what the deployed model answers. The first live run may fail thresholds or show wrong grades; it is owed before these are relied on.
- Code anchors exist only for test automation, so only those competencies get a code reading.
- Two scores can disagree; the profile says why when the skill score is the higher one.
- A skill link follows its competency by name (ADR-013, a `shortcut:`), and proficiency and seniority levels are code, not master data.
- A source in an open contradiction is left out of the skill score. A skill named by the disputed line reads "Contradicted"; a term two skills share contradicts neither.
- One candidate's "Request evidence" asks about claims and about must-haves with nothing on file. A must-have backed below the needed level is picked up only by the job-wide preview (a `shortcut:`).
- A supported claim recorded with a certificate widens nothing yet (epic #974).
- Every new workspace table adds to the tenancy suite; erasure covers the code reading and credential rows.
