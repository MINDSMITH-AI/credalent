// A job's audit trail as CSV (AIV-P2-133): the pilot gate's evidence of who did what, when and why. Pure.
import { clientLabel, type McpClient } from '@/features/mcp/domain/tools';
import type { JobTrailEntry } from '@credalent/audit';
import {
  formatClock,
  formatDate,
  formatDateTime,
  sortableLocalTime,
  zoneLabel,
  type getTranslations,
} from '@credalent/i18n';

type T = Awaited<ReturnType<typeof getTranslations>>;

export type Trail = {
  jobId: string;
  exportedAt: Date;
  /** The workspace's time zone: the file's day, its "exported" line and the local time column use it (AIV-P1-476). */
  timeZone: string;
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

/** The file's name holds the opaque job id and the workspace's day only (AGENTS.md 1.2). */
export const auditFileName = (jobId: string, at: Date, timeZone: string) =>
  `audit-${jobId}-${sortableLocalTime(at, timeZone).slice(0, 10)}.csv`;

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

function change(t: T, jobId: string, timeZone: string, { action, actor, note, before, after }: JobTrailEntry): string {
  // A booking stored without its time keeps its row: the file never fails on one entry.
  const at = (value: unknown) => {
    const when = new Date(String(value));
    return Number.isNaN(when.getTime()) ? String(value) : formatDateTime(when, 'en', timeZone);
  };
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
    case 'interview.scheduled':
      return t('auditTrail.change.booked', { time: at(after?.['scheduledAt']) });
    case 'interview.rescheduled':
      return t('auditTrail.change.moved', { from: at(before?.['scheduledAt']), to: at(after?.['scheduledAt']) });
    // The assistant (ChatGPT or Claude), the tool it used and whether that only prepared a change (ADR-021 point 5).
    case 'connector.tool_called': {
      const tool = `mcp.titles.${String(after?.['tool'])}` as Parameters<T['has']>[0];
      return t(after?.['phase'] === 'preview' ? 'auditTrail.change.connectorPreview' : 'auditTrail.change.connector', {
        client: clientLabel(t, String(after?.['client']) as McpClient),
        tool: t.has(tool) ? t(tool) : String(after?.['tool']),
      });
    }
    case 'application.stage_changed':
    case 'job.stage_changed':
    case 'job.closed':
    case 'job.reopened': {
      const stages = action === 'application.stage_changed' ? 'ranking.stages' : 'jobsList.stage';
      return t('auditTrail.change.stage', {
        from: word(t, stages, before?.['stage']),
        to: word(t, stages, after?.['stage']),
      });
    }
    // A request, pack, share or invitation: its action, who it is about and the reason say it all.
    default:
      return '';
  }
}

/** Header, one line saying what the file is, then one row for every entry, in the order given (oldest first). */
export function auditCsv(
  t: T,
  { jobId, exportedAt, timeZone, exportedBy, entries, members, people, applicants }: Trail,
): string {
  const member = (id: string) => members.get(id) ?? t('auditTrail.unnamedMember', { id });
  const about = ({ subject, after }: JobTrailEntry) => {
    if (subject.type === 'job') return t('auditTrail.about.job');
    if (subject.type === 'rubric_version') return t('auditTrail.about.rubric', { version: String(after?.['version']) });
    if (subject.type === 'pack') return t('auditTrail.about.pack');
    if (subject.type === 'invitation') return t('auditTrail.about.invitation');
    // A request or an interview names its candidate in `after` (AIV-P1-476).
    const personId =
      subject.type === 'application'
        ? applicants.get(subject.id)
        : subject.type === 'candidate'
          ? subject.id
          : after?.['candidateId'];
    // A candidate no longer on record keeps their rows; the opaque id tells them apart.
    return people.get(String(personId ?? '')) ?? t('auditTrail.about.unknown', { id: subject.id });
  };
  // Only a score change says whether a person or the system made it; no row ever names a person who did not act.
  // shortcut: a plain assessment a person runs (`assessCandidate`, only tests and the demo seed call it) reads "Person
  // decision" too; give it a cause and a word of its own if a screen ever calls it.
  // A change with an interview rating came from a submitted scorecard (AIV-P1-476).
  const kind = ({ action, actor, after }: JobTrailEntry) =>
    action !== 'score.changed' || (actor.type !== 'user' && actor.type !== 'system')
      ? ''
      : after?.['rating'] !== undefined
        ? t('auditTrail.kind.scorecard')
        : t(`auditTrail.kind.${actor.type}`);
  // Who was invited says what the invitation was: a guest interviewer or a hiring owner.
  const actionWords = ({ action, after }: JobTrailEntry) => {
    const role = `auditTrail.invited.${String(after?.['role'])}` as Parameters<T['has']>[0];
    return action === 'member.invited' && t.has(role) ? t(role) : t(`auditTrail.actions.${action}`);
  };
  const zone = zoneLabel(timeZone);
  const reason = ({ action, note, noteRemoved }: JobTrailEntry) =>
    noteRemoved
      ? t('auditTrail.noteRemoved')
      : note?.trim()
        ? note
        : t(action === 'rubric.approved' ? 'auditTrail.noReasonApproval' : 'auditTrail.noReason');
  const rows = [
    (
      ['time', 'timeLocal', 'action', 'madeBy', 'actorType', 'kind', 'about', 'reason', 'change', 'entryId'] as const
    ).map((column) => t(`auditTrail.columns.${column}`, { zone })),
    [
      t('auditTrail.intro', {
        jobId,
        time: `${formatDate(exportedAt, 'en', timeZone)}, ${formatClock(exportedAt, 'en', timeZone)}`,
        zone,
        name: member(exportedBy),
      }),
    ],
    ...entries.map((entry) => [
      entry.occurredAt.toISOString(),
      sortableLocalTime(entry.occurredAt, timeZone),
      actionWords(entry),
      entry.actor.type === 'user' ? member(entry.actor.id) : t(`auditTrail.madeBy.${entry.actor.type}`),
      entry.actor.type,
      kind(entry),
      about(entry),
      reason(entry),
      change(t, jobId, timeZone, entry),
      entry.id,
    ]),
  ];
  return rows.map((cells) => `${cells.map(cell).join(',')}\r\n`).join('');
}
