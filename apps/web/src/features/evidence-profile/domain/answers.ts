import type { CompetencyResult } from '@credalent/assessment';
import type { AsksFor, EvidenceItemView, RequestAnswers } from '@credalent/evidence';

// "Answers to your request" (AIV-P1-276): every answer to the candidate's newest request for the job, cited or not, and
// what became of it. Pure: the service reads, this shapes.

/**
 * What the evidence made of one answer: `contradicts` when an item from it is in a contradiction no person has resolved
 * (AIV-P1-275), `used` when the assessment cites an item from it, `not_inspected` when nothing cites it yet; null for
 * "I cannot share this" and an unanswered row.
 */
export type AnswerStatus = 'used' | 'contradicts' | 'not_inspected' | null;

export type AnswerRow = {
  competencyId: string;
  name: string;
  /** The answer to a CV link Credalent could not open (AIV-P1-500): it names no competency, so the row has no card to see. */
  linkItem: boolean;
  answer: RequestAnswers['rows'][number]['answer'];
  /** The file's name, for a viewer who may open it; null for anyone else, who reads "A file". */
  fileName: string | null;
  /** The way to the raw answer, for admins and recruiters only: the file route, or the link she gave. */
  href: string | null;
  answeredAt: Date | null;
  status: AnswerStatus;
  /** What was asked for by name (AIV-P1-561), and where it stands. */
  asked?: {
    for: AsksFor;
    state: 'waiting' | 'received' | 'declined';
    at: Date;
    credential: RequestAnswers['rows'][number]['credential'] | null;
    /** The received assessment or certificate a person may record details of; null for anyone else. */
    recordSourceId: string | null;
  };
};

export type AnswersView = {
  sentAt: Date;
  answered: boolean;
  rows: AnswerRow[];
  /** The candidate's claims a certificate may support. */
  claims?: { id: string; text: string }[];
};

/** The rows in the scoring guide's order, then the link items'; a competency the approved guide does not name is left out. */
export function answerRows(
  answers: RequestAnswers,
  names: ReadonlyMap<string, string>,
  results: readonly CompetencyResult[],
  evidence: readonly EvidenceItemView[],
  fileNames: ReadonlyMap<string, string>,
): AnswersView {
  const cited = new Set(results.flatMap((r) => [...r.proven.itemIds, ...r.claimItemIds]));
  const order = [...names.keys()];
  const rows = answers.rows
    .filter((r) => r.linkItem || names.has(r.competencyId))
    .toSorted(
      (a, b) =>
        Number(!!a.linkItem) - Number(!!b.linkItem) || order.indexOf(a.competencyId) - order.indexOf(b.competencyId),
    )
    .map((r): AnswerRow => {
      const sources = new Set(r.sourceIds);
      const made = evidence.filter((i) => sources.has(i.source.id));
      const status: AnswerStatus =
        // Any answer that became evidence has a status, even beside "I cannot share this" (a note with it, say).
        r.answer === 'file' || r.answer === 'link' || r.answer === 'note' || r.sourceIds.length > 0
          ? made.some((i) => i.openContradiction)
            ? 'contradicts'
            : made.some((i) => cited.has(i.id))
              ? 'used'
              : 'not_inspected'
          : null;
      return {
        competencyId: r.competencyId,
        name: names.get(r.competencyId) ?? '',
        linkItem: !!r.linkItem,
        answer: r.answer,
        fileName: (r.fileId && fileNames.get(r.fileId)) || null,
        // The file opens through the route that issues its 5-minute link and audits it; the id is opaque.
        href: r.fileId ? `/api/files/${r.fileId}/link` : r.link,
        answeredAt: r.answeredAt,
        status,
        ...(r.asksFor && {
          asked: {
            for: r.asksFor,
            state: !r.answer
              ? ('waiting' as const)
              : r.answer === 'cannot_share'
                ? ('declined' as const)
                : ('received' as const),
            at: r.answeredAt ?? answers.sentAt,
            credential: r.credential ?? null,
            // SAFETY: recording is for admins and recruiters, the members who may open the answer (`href`).
            recordSourceId:
              (r.fileId || r.link) && r.asksFor !== 'portfolio'
                ? (made.find((i) => i.source.kind === 'assessment' || i.source.kind === 'certification')?.source.id ??
                  null)
                : null,
          },
        }),
      };
    });
  // From the request, not the rows: a scoring guide approved since may name none of the competencies she answered.
  // Never an assessment's or certificate's own line, and one line once, however many copies mapping made of it.
  const claims = [
    ...new Map(
      evidence
        .filter((i) => i.provenance === 'claim' && i.source.kind !== 'assessment' && i.source.kind !== 'certification')
        .map((i) => [i.excerpt, { id: i.id, text: i.excerpt.slice(0, 120) }] as const),
    ).values(),
  ];
  return { sentAt: answers.sentAt, answered: answers.answered, rows, ...(rows.some((r) => r.asked) && { claims }) };
}
