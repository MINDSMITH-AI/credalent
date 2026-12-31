import { CLIENT_NAME_MAX, hasDuplicateEmail, RECIPIENTS_MAX, type CitedStatement } from '@credalent/decisions';
import type { getTranslations } from '@credalent/i18n';
import type { PackResultsData } from '@credalent/notifications';
import { z } from 'zod';
import type { RenderedEmail } from './emailPreview.ts';
import { isAssessment, numberedSources, type PackPage, type ShareView, type SourcedRow } from './pack.ts';

// AIV-P1-306: a decided pack's results as one report. The email's body, its preview and "Copy report" all come from
// `resultsReport` (and notifications' `resultsText` for plain text), so what the recruiter checks is what leaves.

type T = Awaited<ReturnType<typeof getTranslations>>;
type Report = PackResultsData;
type Section = Report['people'][number]['sections'][number];
type Member = PackPage['members'][number];
/** The pack as its results are built, on the server only. */
export type ResultsPack = PackPage;
/** Rubric levels run 0 to 5, as the shared NeedVsProvenBar draws them. */
const LEVELS = 5;

/** A colleague by display name; one with none is read as their address, which never leaves in a report. */
const named = (by: string | null) => (by?.includes('@') ? null : by);

/** Every text on one line: a line break inside a name or a finding could otherwise draw another person's entry. */
const oneLine = (report: Report): Report =>
  JSON.parse(JSON.stringify(report), (_key, value: unknown) =>
    typeof value === 'string' ? value.replace(/[\s\p{Cc}]+/gu, ' ').trim() : value,
  ) as Report;

const section = (title: string, items: Section['items'], empty: string): Section => ({
  title,
  items: items.length > 0 ? items : [{ text: empty, source: null }],
});

/**
 * The results of a decided pack, in the pack's order and the pack's own words. SAFETY: built from the fields named here
 * only (AGENTS.md 1.9): no stored quote, contact field, file, recruiter's fact or note, recorded reason or interviewer's
 * recommendation is read. The findings themselves are the model's sentences about those quotes, so one may stay close to
 * the CV's or an interviewer's words: the preview is where a person checks that before it leaves. Credalent's own
 * recommendation is left out too: the decision is made.
 */
export function resultsReport(
  pack: Pick<ResultsPack, 'job' | 'nextRound' | 'members'> & { decided: NonNullable<PackPage['decided']> },
  t: T,
): Report {
  const roundName = (round: number, name: string | null) => name ?? t('interviews.roundNumber', { n: round });
  const { decided, nextRound: next } = pack;
  const decisionOf = (decision: Member['decision']) => {
    // SAFETY: a decision is never made up: a decided pack has one per member, or there is no report (AGENTS.md 1.5).
    if (!decision) throw new Error('a member has no recorded decision');
    if (decision !== 'advance') return t(`decisionPack.record.options.${decision}`);
    return next
      ? t('decisionPack.record.options.advance', { round: roundName(next.n, next.name) })
      : t('decisionPack.record.advanceNext');
  };

  const cited = (statement: CitedStatement) => ({
    text: statement.text,
    source: numberedSources(statement.citations)
      .map((cite) => {
        const { label, claim } = cite;
        const source = isAssessment(cite)
          ? t('decisionPack.summary.assessment')
          : t('decisionPack.summary.source', { label });
        // SAFETY: the candidate's own word is labelled a claim wherever it is cited (AGENTS.md 1.6).
        return claim ? t('emails.packResults.claimSource', { claim: t('evidence.provenance.claim'), source }) : source;
      })
      .join(' · '),
  });
  const level = ({ name, proven, claimed, needed, interview }: SourcedRow) => {
    const short = needed - proven;
    const line = [
      t('score.level', { proven, levels: LEVELS, needed: t('proficiency.level', { level: needed }) }),
      ...(short <= 0
        ? []
        : [
            claimed >= needed
              ? t('score.shortClaimed', { short })
              : claimed > proven
                ? t('score.shortPartlyClaimed', { short })
                : t('score.short', { short }),
          ]),
    ].join(' · ');
    return {
      text: t('emails.packResults.level', { name, level: line }),
      source: interview ? t('decisionPack.summary.source', { label: interview }) : t('decisionPack.summary.assessment'),
    };
  };

  const evidence = ({ summary, backedScore }: Member): Section[] => {
    const [strengthsTitle, risksTitle] = [t('decisionPack.summary.strengths'), t('decisionPack.summary.risks')];
    if (summary.status === 'ready') {
      const { strengths, risks, round1 } = summary.summary;
      const none = t('decisionPack.summary.none');
      return [
        // SAFETY: with nothing inspected, nothing is listed as shown by evidence (AGENTS.md 1.6), as the client view does.
        backedScore === 0
          ? section(strengthsTitle, [], t('decisionPack.preview.noProven'))
          : section(strengthsTitle, strengths.map(cited), none),
        section(risksTitle, risks.map(cited), none),
        ...(round1 ? [section(t('decisionPack.summary.round1'), [cited(round1)], none)] : []),
      ];
    }
    // No summary: the competencies of the assessment they joined with (`resultsIn` reads them for one still preparing).
    const { strengths, risks } = summary.status === 'unavailable' ? summary : { strengths: [], risks: [] };
    return strengths.length + risks.length === 0
      ? [section(strengthsTitle, [], t('decisionPack.summary.unavailable'))]
      : [
          section(strengthsTitle, strengths.map(level), t('decisionPack.preview.noStrengths')),
          section(risksTitle, risks.map(level), t('decisionPack.preview.noRisks')),
        ];
  };

  const interviews = ({ scorecards, early, findings }: Member): Section => {
    const rounds = [...new Set(scorecards.map((s) => s.round))];
    return section(
      t('decisionPack.interviews.label'),
      [
        ...rounds.map((round) => {
          const inRound = scorecards.filter((s) => s.round === round);
          return {
            text: [
              t('decisionPack.interviews.round', {
                round: roundName(round, inRound[0]?.roundName ?? null),
                count: inRound.length,
              }),
              ...inRound.flatMap((s) => named(s.by) ?? []),
            ].join(t('decisionPack.interviews.separator')),
            source: null,
          };
        }),
        ...early.map((e) => ({
          text: t('decisionPack.interviews.early', { round: roundName(e.round, e.roundName) }),
          source: null,
        })),
        ...findings.map((f) => {
          const round = roundName(f.round, f.roundName);
          return {
            text: t('decisionPack.findings.line', { name: f.competency, rating: f.rating, round }),
            source: t('decisionPack.summary.source', { label: t('decisionPack.summary.interviewSource', { round }) }),
          };
        }),
      ],
      t('decisionPack.interviews.none'),
    );
  };

  const by = named(decided.by);
  return oneLine({
    title: t('emails.packResults.subject', { jobTitle: pack.job }),
    recorded: by
      ? t('emails.packResults.recorded', { name: by, date: decided.at })
      : t('emails.packResults.recordedUnknown', { date: decided.at }),
    people: pack.members.map((m) => ({
      name: m.name ?? t('ranking.unnamed'),
      decision: decisionOf(m.decision),
      scores: [
        t('score.backedUpToCompact', { backed: m.backedScore, upTo: m.upperBound }),
        ...(m.now
          ? [
              m.added
                ? t('decisionPack.now.line', { now: m.now.backedScore, joined: m.backedScore, date: m.added.at })
                : t('decisionPack.now.lineUndated', { now: m.now.backedScore, joined: m.backedScore }),
            ]
          : []),
      ],
      sections: [interviews(m), ...evidence(m)],
    })),
    closing: [
      t('emails.packResults.basis', { interviews: pack.members.some((m) => m.findings.length) ? 'yes' : 'no' }),
      t('emails.packResults.closing'),
    ],
  });
}

/** The previewed report by its digest: the server builds the report again and refuses when it differs. */
const previewed = { jobId: z.uuid(), packId: z.uuid(), digest: z.string().regex(/^[0-9a-f]{64}$/) };

/** Who gets the email. The name is audited and listed on the pack, so it may not be an address (AGENTS.md 1.2). */
export const resultsRecipientSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(CLIENT_NAME_MAX)
    .regex(/^[^@]*$/),
  email: z.email().max(254),
});

/** "Send email": the preview's digest and send id, and 1 to 10 people. Strict: no report text comes from the browser. */
export const sendResultsSchema = z.strictObject({
  ...previewed,
  sendId: z.uuid(),
  recipients: z
    .array(resultsRecipientSchema)
    .min(1)
    .max(RECIPIENTS_MAX)
    .refine((rows) => !hasDuplicateEmail(rows.map((r) => r.email)), 'duplicate_email'),
});
export const copyResultsSchema = z.strictObject(previewed);

/** `unconfirmed`: no answer came back, so the emails may have gone. */
export type ResultsError = 'notDecided' | 'rawData' | 'changed' | 'failed' | 'unconfirmed';
type Refused = { status: 'error'; error: ResultsError };
export type ResultsPreview =
  | {
      status: 'ready';
      report: Report;
      digest: string;
      sendId: string;
      /** The email as it leaves, branded (AIV-P1-551); null where email does not leave here or cannot be rendered. */
      email: RenderedEmail | null;
    }
  | Refused;
export type SendResultsResult = { status: 'sent' } | Refused;
export type CopyResultsResult = { status: 'copied'; text: string } | Refused;

/** One results email as the pack page lists it, from the audit log and the send log. */
export type SentResult = {
  id: string;
  name: string;
  at: Date;
  /** `unknown`: the send log no longer has the email. */
  status: 'sending' | 'sent' | 'notDelivered' | 'unknown';
};

/** "Email the results", or "Copy the results" where email is off; its controller hook builds it. */
export type ResultsView = Pick<
  ShareView,
  'open' | 'onOpenChange' | 'recipients' | 'onRecipientChange' | 'onAdd' | 'onRemove' | 'errors' | 'onConfirm'
> & {
  preview: ResultsPreview | { status: 'loading' };
  /** Why the last confirm sent nothing; `changed` shows beside the reloaded preview. */
  error: ResultsError | null;
  /** A send from this open dialog had no answer, so it may have gone. */
  unconfirmed: boolean;
  copied: 'copied' | 'failed' | null;
};
