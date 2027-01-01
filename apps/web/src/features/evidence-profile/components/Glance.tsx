'use client';
// Candidate profile redesign, board 5.2c (docs/01-design/artboards/CandidateNew.dc.html): the ink band with the score
// ring, and the "Why" card, on AIV-P1-264's Simple mode rules (AIV-P1-263). Deviations, each for a rule or the data:
// - AIV-P1-511 (Credalent Blue, layout unchanged): the band is the panel tokens (bg-panel, text-on-panel), the ring the
//   shared Ring with value and upTo, the three figures the shared Kpi each with its basis, "Top pick" a shared Chip;
//   the artboard's "Up to N / if the claims hold" is the shared Stat beside the ring;
// - the ring and the "Top pick" word are not the highlighter: its exception list is frozen (AIV-P1-384, DESIGN.md);
// - "Request evidence", "Choose for interview" and "Add to shortlist" sit under the band, not inside it: the shared
//   buttons are drawn for a surface, and the board's "Plan Round 2" leads them once a held round recommends the person (AIV-P1-784);
// - the board's fourth figure repeats the score the ring shows, so the tiles are the rank, the skills at the needed level
//   and the share confirmed by a second source (not yet available when no score rests on checked work);
// - with a backed score of 0, "Request evidence" is the one primary button and comes first (AIV-P1-278); on a held
//   person (not assessed yet) "Assess fully" is, and comes before it (AIV-P2-164);
// - the CV facts are the CV's current position and the years its positions span, marked "From the CV, not verified"
//   (CvFacts, AIV-P1-256): CV parsing stores no location or notice period, and a range is never turned into a count;
// - no gendered pronouns (fairness X3): the headline names the candidate;
// - the headline's second line is ScoreWithUncertainty's caption, "68 of 100 backed by evidence · up to 84 if claims
//   hold", not the board's sentence: one notation everywhere (AIV-P1-328, AGENTS.md 1.6);
// - "Why" lists inspected strengths, CV-only strengths (neutral ink, "not yet checked") and the gap, by Simple mode's rules.
// - AIV-P1-466: with a request sent and waiting for the candidate, the line that would ask for one reads "Evidence
//   requested 12 Dec. Waiting for Fatima." and "Request evidence" is no longer the primary button; the board draws no
//   waiting state.
// - AIV-P2-165: the same line follows the request's status chip: "Fatima answered your evidence request. Review the
//   answers." (a link to them) once answered, and "The evidence request to Priya was not delivered. Check the address and
//   send again." once its email bounced; never "Request evidence" while an answer waits.
// - AIV-P1-783: an answer to review is the headline of a strong match too, by the ranking's `nextAction`, so Candidates
//   and this page name one step; with something they said they cannot share, the line sends it to the interview.

import type { RequestState } from '@credalent/evidence';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  CheckIcon,
  Chip,
  Kpi,
  Link as TextLink,
  ReviewBadge,
  Ring,
  Stat,
  ValueBasis,
  type MenuItem,
  StatusBadge,
} from '@credalent/ui';
import { ArrowLeftRight } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { compareHref } from '@/features/compare/domain/compare.ts';
import { firstNameOf } from '@/features/evidence-requests/domain/request.ts';
import { formatScore, scoreOf } from '@/features/ranking/domain/score.ts';
import { rankOf, type CandidateRow, type Skill } from '@/features/ranking/domain/ranking.ts';
import { nextAction } from '@/features/ranking/domain/nextAction.ts';
import {
  countedAssessed,
  gap,
  strengths,
  suggestion,
  topPick,
  verifiedPercent,
} from '@/features/ranking/domain/simple.ts';
import type { NextRoundOffer } from '@/features/interviews/domain/interviews.ts';
import type { CvFacts as Facts } from '../domain/cvFacts.ts';
import { compareWith, suggestionLine } from '../domain/simple.ts';
import type { CvRetryView, CvView } from '../domain/cvStatus.ts';
import { CvFacts } from './CvFacts.tsx';
import { CvStatusLine } from './CvStatusLine.tsx';
import { icon } from './icon.tsx';

const check = <CheckIcon className="size-3.5 shrink-0" />;
const below = icon(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5v5M12 16h.01" />
  </>,
);
const page = icon(<path d="M7 3h7l4 4v14H7zM14 3v4h4" />);

/** "Compare with #2 and #3" as a header menu action (AIV-P1-694): the compare page with this candidate and the two highest-ranked others. */
export function compareItem(
  t: ReturnType<typeof useTranslations<'evidenceProfile.simple'>>,
  rows: CandidateRow[],
  personId: string,
  jobId: string,
): MenuItem | null {
  const others = compareWith(rows, personId);
  const [first, second] = others;
  if (!first) return null;
  const label = second
    ? t('compareWith', { first: first.score.rank, second: second.score.rank })
    : t('compareWithOne', { first: first.score.rank });
  return {
    id: 'compare',
    label,
    icon: <ArrowLeftRight aria-hidden="true" className="size-4" />,
    // compareHref builds the path from opaque ids, which typed routes cannot check.
    link: <Link href={compareHref(jobId, [personId, ...others.map((r) => r.personId)]) as Route} />,
  };
}

/** "Review the answers" in the headline (AIV-P2-165): the answers block on the same page. */
const answersLink = (chunks: ReactNode) => (
  <TextLink href="#answers" className="underline underline-offset-2">
    {chunks}
  </TextLink>
);

/** The summary lines that tell the person to request evidence: a request already waiting replaces them (AIV-P1-466). */
const ASKS_FOR_EVIDENCE: readonly string[] = ['verifyFirst', 'moreEvidence'];

/** A round after the first is planned or under way: the person goes on, whatever is still thin (AIV-P1-784). */
export const goesOn = ({ interview }: Pick<CandidateRow, 'interview'>) =>
  !!interview && interview.round > 1 && interview.status !== 'completed';

export function GlanceSummary({
  row,
  rows,
  name,
  hired = false,
  cvFacts,
  cv = null,
  retry,
  onAddName,
  actions,
  requestedAt = null,
  requestState = null,
  requestFailure = null,
  nextRound = null,
  mayAsk = true,
  notShared = false,
}: {
  /** The candidate's ranking row; null or unscored while the assessment is not ready. */
  row: CandidateRow | null;
  rows: CandidateRow[];
  name: string;
  /** Their hire is recorded for the job: the headline, with no suggestion beside it. */
  hired?: boolean | undefined;
  cvFacts: Facts | null;
  /** Where the CV stopped, when nothing runs that could bring a score: said instead of promising one (AIV-P1-800). */
  cv?: CvView | null;
  retry?: CvRetryView | undefined;
  /** Opens "Correct name", while the CV was read and no name is on record. */
  onAddName?: (() => void) | undefined;
  /** "Choose for interview", "Add to shortlist" and "Request evidence", as the page offers them. */
  actions: ReactNode;
  /** A request sent and still waiting for the candidate (AIV-P1-466), ISO: the summary says so instead of asking again. */
  requestedAt?: string | null | undefined;
  /** The open request's status chip state (AIV-P2-163): an answer or an undelivered email replaces the waiting line. */
  requestState?: RequestState | null | undefined;
  requestFailure?: 'failed' | 'bounced' | null | undefined;
  /** The round to plan after a recommended one (AIV-P1-784): the headline says so, never "Request evidence". */
  nextRound?: NextRoundOffer | null | undefined;
  /** The viewer may request evidence: a hiring owner or an interviewer is never told to (AIV-P1-784). */
  mayAsk?: boolean;
  /** They said they cannot share evidence for a competency still below the need (AIV-P1-783): not asked for again. */
  notShared?: boolean;
}) {
  const t = useTranslations();
  const tRank = useTranslations('ranking');
  const format = useFormatter();
  const firstName = firstNameOf(name) ?? name;
  // What the open request needs next, as its chip says (AIV-P2-165); else "Evidence requested 12 Dec. Waiting for
  // Fatima.", in the viewer's time zone (AGENTS.md 3.9).
  // shortcut: no "reviewed" state exists, so the answered line stays until the request is closed or replaced; upgrade when one does.
  const waiting =
    requestState === 'answered'
      ? t.rich('evidenceProfile.simple.answered', {
          firstName,
          link: answersLink,
        })
      : requestState === 'notDelivered'
        ? t('evidenceProfile.simple.notDelivered', { firstName, failure: requestFailure ?? 'failed' })
        : requestedAt
          ? t('evidenceProfile.simple.waiting', {
              date: format.dateTime(new Date(requestedAt), { day: 'numeric', month: 'short' }),
              firstName,
            })
          : notShared && t('evidenceProfile.simple.notShared', { firstName });
  const review = row && requestState && nextAction({ ...row, request: requestState })?.kind === 'reviewAnswers';
  const score = row?.score ?? null;
  // A recorded decision is the headline: no suggestion to act on, and no "waiting" line (AIV-P1-689).
  const decided = hired
    ? 'hired'
    : row?.stage === 'round2_shortlist' || row?.stage === 'not_advanced'
      ? row.stage
      : null;
  const percent = score && verifiedPercent(score);
  const top = score !== null && topPick(rows) === row?.personId;
  // `rows` are the job's people still on it: the ranking page's count, assessed or not (AIV-P1-488).
  const notAssessed = rows.length - countedAssessed(rows);
  const figures: (readonly [label: string, value: string | null, detail?: string | undefined])[] = score
    ? [
        [
          t('evidenceProfile.simple.rankLabel'),
          rankOf(tRank, { ...score, claimsOnly: !!score.band }, rows.length),
          notAssessed > 0 ? t('evidenceProfile.simple.rankNotAssessed', { count: notAssessed }) : undefined,
        ],
        [
          t('evidenceProfile.simple.atNeedLabel'),
          t('evidenceProfile.simple.atNeed', { meets: score.meetsNeed, count: score.competencyCount }),
        ],
        [
          t('evidenceProfile.simple.verifiedLabel'),
          percent === null ? null : t('ranking.simple.percent', { value: percent }),
        ],
      ]
    : [];
  const line = score ? suggestionLine(score, top) : null;
  const asks = line !== null && ASKS_FOR_EVIDENCE.includes(line);
  const interview = row?.interview;
  const roundName = interview && (interview.roundName ?? t('interviews.roundNumber', { n: interview.round }));
  const caption = score ? formatScore(t, scoreOf(score)).caption : '';
  return (
    <section aria-labelledby="glance" className="flex flex-col gap-4">
      <h2 id="glance" className="sr-only">
        {t('evidenceProfile.simple.summary')}
      </h2>
      {score ? (
        // The band always uses the dark tokens (as AuthPage's ink panel): the light Ring arc on the panel is only 2.81:1, below 3:1.
        <div
          data-theme="dark"
          className="flex flex-wrap items-center gap-x-6 gap-y-5 rounded-card bg-panel p-6 text-on-panel"
        >
          <Ring
            value={score.backedScore}
            upTo={score.upperBound}
            label={caption}
            unit={t('evidenceProfile.simple.ofHundred')}
            unavailableLabel={t('score.unavailable')}
          />
          {/* Only when open claims could raise it: the claim range counts zero in the backed score (AGENTS.md 1.6). */}
          {score.upperBound > score.backedScore && (
            <Stat
              value={t('evidenceProfile.simple.upToStat', { upTo: score.upperBound })}
              caption={t('evidenceProfile.simple.upToCaption')}
            />
          )}
          <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-3">
            <p className="flex flex-wrap items-center gap-2">
              {/* "Too little is inspected" and "Top pick" never show together. */}
              {top && !hired && line !== 'moreEvidence' && (
                // The top pick is a Chip with its word: the highlighter exception list is frozen (AIV-P1-384).
                <Chip tone="ink">{t('evidenceProfile.simple.topPick')}</Chip>
              )}
              {/* SAFETY: a suggestion orders attention; it rejects, contacts and hides no one (AGENTS.md 1.5). */}
              {hired ? (
                <StatusBadge status="supported" label={t('people.all.only.hired')} />
              ) : (
                <ReviewBadge review={suggestion(score)} label={t(`ranking.suggestion.${suggestion(score)}`)} />
              )}
            </p>
            <p className="font-display text-title font-bold">
              {decided
                ? t(`evidenceProfile.simple.decided.${decided}`, { name })
                : nextRound
                  ? t('evidenceProfile.simple.recommended', {
                      name,
                      after: t('interviews.roundNumber', { n: nextRound.after }),
                      round: nextRound.name ?? t('interviews.roundNumber', { n: nextRound.round }),
                    })
                  : review
                    ? waiting
                    : asks && row && goesOn(row)
                      ? t('evidenceProfile.simple.goesOn', { name, round: roundName ?? '' })
                      : asks && waiting
                        ? waiting
                        : asks && !mayAsk && interview?.status === 'completed'
                          ? t('evidenceProfile.simple.held', { name, round: roundName ?? '' })
                          : t(`evidenceProfile.simple.line.${line ?? 'moreEvidence'}`, { name })}
            </p>
            {/* The ring already names the caption to assistive technology. */}
            <p aria-hidden="true" className="text-body text-on-panel-2">
              {caption}
            </p>
          </div>
          {/* Three equal tiles, so the figures line up (AIV-P1-530). */}
          <div className="grid flex-[1_1_40rem] grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-3">
            {figures.map(([label, value, detail]) => (
              <div key={label} className="flex *:flex-1">
                <Kpi
                  label={label}
                  value={value}
                  detail={detail}
                  basis="observed"
                  basisLabel={t('ranking.observed')}
                  notAvailableLabel={t('ranking.notYetAvailable')}
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <Card>
          <p className="flex flex-wrap items-center gap-2 text-body text-text">
            {hired ? (
              <>
                <StatusBadge status="supported" label={t('people.all.only.hired')} />
                {t('evidenceProfile.simple.decided.hired', { name })}
              </>
            ) : row?.noEvidence ? (
              // AIV-P1-325: assessed, nothing cited: no match, and the suggestion the Ranking gives it.
              <>
                <ReviewBadge review="moreEvidence" label={t('ranking.suggestion.moreEvidence')} />
                {waiting || t('ranking.noEvidence')}
              </>
            ) : cv ? (
              <CvStatusLine cv={cv} name={name} retry={retry} />
            ) : (
              <>
                {t(row?.held ? 'evidence.cvStatus.notAssessed' : 'evidenceProfile.simple.notReady')}
                <ValueBasis basis="not-available" label={t('ranking.notYetAvailable')} />
              </>
            )}
            {onAddName && <Button onClick={onAddName}>{t('candidateProfile.name.add')}</Button>}
          </p>
        </Card>
      )}
      {cvFacts && (
        <div className="flex items-start gap-2">
          <span className="mt-1 flex text-text-2">{page}</span>
          <CvFacts facts={cvFacts} />
        </div>
      )}
      <div className="flex flex-wrap gap-3">{actions}</div>
    </section>
  );
}

/** "Why": the two strengths and the gap, Simple mode's shared rules (AIV-P1-263). */
export function GlanceWhy({ skills }: { skills: readonly Skill[] }) {
  const t = useTranslations('evidenceProfile.simple');
  const lack = gap(skills);
  const lines = strengths(skills);
  return (
    <Card>
      <section aria-labelledby="why" className="flex flex-col gap-3">
        <h2 id="why" className="font-display text-section text-text">
          {t('why')}
        </h2>
        {lines.length === 0 && !lack ? (
          <p className="text-body text-text-2">{t('nothingYet')}</p>
        ) : (
          <ul className="flex flex-col gap-2 text-body text-text">
            {lines.map((s) => (
              <li key={s.name} className="flex items-start gap-3">
                {/* Status colour travels with an icon and words (DESIGN.md); a claim stays neutral ink. */}
                <span className={`mt-1 flex ${s.source === 'proven' ? 'text-ok-text' : 'text-text-2'}`}>
                  {s.source === 'proven' ? check : page}
                </span>
                {t(s.source === 'proven' ? 'strengthProven' : 'strengthCv', { name: s.name })}
              </li>
            ))}
            {lack && (
              <li className="flex items-start gap-3">
                <span className="mt-1 flex text-warn-text">{below}</span>
                {t('gap', { name: lack })}
              </li>
            )}
          </ul>
        )}
      </section>
    </Card>
  );
}

/** "Assess fully" on a held person, "Choose for interview", "Add to shortlist" and "Request evidence": each opens a preview; one is primary. */
export function GlanceActions({
  assess,
  planNext,
  invite,
  shortlist,
  requestEvidence,
  focusRequestEvidence = false,
  nothingBacked = false,
  removal,
}: {
  /** Held, not assessed yet (AIV-P2-164): "Assess fully" is the one primary button and comes first. */
  assess?: (() => void) | null | undefined;
  /** "Plan Round 2" (AIV-P1-784): the one primary button, first; asking for evidence steps back. */
  planNext?: ReactNode;
  invite: (() => void) | null;
  shortlist: (() => void) | null;
  requestEvidence: (() => void) | null;
  focusRequestEvidence?: boolean | undefined;
  /** A backed score of 0 (AIV-P1-278): "Request evidence" is the one primary button and comes first. */
  nothingBacked?: boolean | undefined;
  /** "Remove from job" or "Restore to job" (AIV-P1-465), last: never the view's primary action. */
  removal?: ReactNode;
}) {
  const t = useTranslations();
  const lead = assess ? 'assess' : planNext ? 'round' : nothingBacked ? 'request' : 'invite';
  const request = requestEvidence && (
    <Button
      variant={lead === 'request' ? 'primary' : 'secondary'}
      onClick={requestEvidence}
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- My desk's "Step in" lands here on purpose; it opens nothing
      autoFocus={focusRequestEvidence}
    >
      {t('evidenceRequests.open')}
    </Button>
  );
  return (
    <>
      {assess && (
        <Button variant="primary" aria-haspopup="dialog" onClick={assess}>
          {t('ranking.assess.run')}
        </Button>
      )}
      {planNext}
      {lead === 'request' && request}
      {invite && (
        <Button variant={lead === 'invite' ? 'primary' : 'secondary'} onClick={invite}>
          {t('evidenceProfile.simple.invite')}
        </Button>
      )}
      {shortlist && <Button onClick={shortlist}>{t('evidenceProfile.simple.shortlist')}</Button>}
      {lead !== 'request' && request}
      {removal}
    </>
  );
}
