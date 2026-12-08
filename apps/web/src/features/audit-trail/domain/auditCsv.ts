// A job's audit trail as CSV (AIV-P2-133): the pilot gate's evidence of who did what, when and why. Pure.
import type { JobTrailEntry } from '@credalent/audit';
import type { getTranslations } from '@credalent/i18n';

type T = Awaited<ReturnType<typeof getTranslations>>;

export type Trail = {
  jobId: string;
  exportedAt: Date;
  /** The exporter's identity user id, named through `members`. */
  exportedBy: string;
  entries: readonly JobTrailEntry[];
  /** Display names by identity user id; a member with none reads by their opaque id, never their email. */
  members: ReadonlyMap<string, string>;
  /** Candidates' display names by person id. */
  people: ReadonlyMap<string, string>;
  /** The person of each application, which a candidate's stage change is about. */
  applicants: ReadonlyMap<string, string>;
};

/** The file's name holds the opaque job id and the UTC day only (AGENTS.md 1.2). */
export const auditFileName = (jobId: string, at: Date) => `audit-${jobId}-${at.toISOString().slice(0, 10)}.csv`;

// SAFETY: a spreadsheet runs a cell that starts with one of these as a formula; the apostrophe makes it text.
// shortcut: where a spreadsheet's list separator is ";", a cell holding ";=" can split into a new cell that starts a
// formula; write .xlsx, or the reader's separator, if the pilot opens the file that way.
export const cell = (text: string) => `"${(/^[=+\-@\t\r\n]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;

/** An enum value's message, or the stored value itself when the app has no word for it: never an empty cell. */
const word = (
  t: T,
  group: 'jobsList.stage' | 'ranking.stages' | 'scorecard.ratings' | 'auditTrail.decisions',
  value: unknown,
) => {
  const key = `${group}.${String(value)}` as Parameters<T['has']>[0];
  return t.has(key) ? t(key) : String(value);
};

const CAUSES = ['evidence', 'contradiction', 'rubric'] as const;
const causeOf = (value: unknown) => CAUSES.find((c) => c === value);

function change(t: T, jobId: string, { action, actor, note, before, after }: JobTrailEntry): string {
  switch (action) {
    case 'rubric.approved':
      return t('auditTrail.change.approved', { version: String(after?.['version']) });
    case 'score.changed': {
      const from = before?.['backedScore'];
      const to = String(after?.['backedScore']);
      const score =
        from === undefined
          ? t('auditTrail.change.firstScore', { to })
          : t('auditTrail.change.score', { from: String(from), to });
      const rating = after?.['rating'];
      if (rating !== undefined)
        return t('auditTrail.change.rated', { score, rating: word(t, 'scorecard.ratings', rating) });
      const cause = causeOf(after?.['cause']);
      if (actor.type !== 'system') return score;
      // With evidence mapping on, a scoring guide approval arrives as EvidenceMapped and is stored with cause `evidence`:
      // for that cause alone, a new rubric version in the stored before and after says it was an approval. Any other
      // cause keeps its own words, and a row with no cause stays the score alone, so a missing cause shows.
      // shortcut: a first assessment has no before, so one stored after an approval reads by its stored cause; add the
      // approval's id to the cause when the pilot shows the difference matters.
      const approved =
        cause === 'evidence' &&
        !!before?.['rubricVersionId'] &&
        before['rubricVersionId'] !== after?.['rubricVersionId'];
      // An owner-run rescore names the job as its cause and says in its note what it did; the note ends in a full stop.
      const rescore = cause === 'rubric' && after?.['causeId'] === jobId && note;
      const said = approved
        ? t('auditTrail.cause.rubric')
        : rescore
          ? rescore.replace(/\.$/, '')
          : cause && t(`auditTrail.cause.${cause}`);
      return said ? t('auditTrail.change.system', { cause: said, score }) : score;
    }
    case 'decision.recorded':
      return word(t, 'auditTrail.decisions', after?.['decision']);
    case 'hire.recorded':
      return t('auditTrail.change.hired');
    default: {
      const stages = action === 'application.stage_changed' ? 'ranking.stages' : 'jobsList.stage';
      return t('auditTrail.change.stage', {
        from: word(t, stages, before?.['stage']),
        to: word(t, stages, after?.['stage']),
      });
    }
  }
}

/** Header, one line saying what the file is, then one row for every entry, in the order given (oldest first). */
export function auditCsv(t: T, { jobId, exportedAt, exportedBy, entries, members, people, applicants }: Trail): string {
  const member = (id: string) => members.get(id) ?? t('auditTrail.unnamedMember', { id });
  const about = ({ subject, after }: JobTrailEntry) => {
    if (subject.type === 'job') return t('auditTrail.about.job');
    if (subject.type === 'rubric_version') return t('auditTrail.about.rubric', { version: String(after?.['version']) });
    const personId = subject.type === 'application' ? applicants.get(subject.id) : subject.id;
    // A candidate no longer on record keeps their rows; the opaque id tells them apart.
    return people.get(personId ?? '') ?? t('auditTrail.about.unknown', { id: subject.id });
  };
  // Only a score change says whether a person or the system made it; no row ever names a person who did not act.
  // shortcut: a plain assessment a person runs (`assessCandidate`, only tests and the demo seed call it) reads "Person
  // decision" too; give it a cause and a word of its own if a screen ever calls it.
  const kind = ({ action, actor }: JobTrailEntry) =>
    action !== 'score.changed' || (actor.type !== 'user' && actor.type !== 'system')
      ? ''
      : t(`auditTrail.kind.${actor.type}`);
  const reason = ({ action, note }: JobTrailEntry) =>
    note?.trim() ? note : t(action === 'rubric.approved' ? 'auditTrail.noReasonApproval' : 'auditTrail.noReason');
  const rows = [
    (['time', 'action', 'madeBy', 'actorType', 'kind', 'about', 'reason', 'change', 'entryId'] as const).map((column) =>
      t(`auditTrail.columns.${column}`),
    ),
    [
      t('auditTrail.intro', {
        jobId,
        time: exportedAt.toISOString().slice(0, 19).replace('T', ' '),
        name: member(exportedBy),
      }),
    ],
    ...entries.map((entry) => [
      entry.occurredAt.toISOString(),
      t(`auditTrail.actions.${entry.action}`),
      entry.actor.type === 'user' ? member(entry.actor.id) : t(`auditTrail.madeBy.${entry.actor.type}`),
      entry.actor.type,
      kind(entry),
      about(entry),
      reason(entry),
      change(t, jobId, entry),
      entry.id,
    ]),
  ];
  return rows.map((cells) => `${cells.map(cell).join(',')}\r\n`).join('');
}
