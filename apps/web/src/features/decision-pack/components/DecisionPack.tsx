'use client';
// Deviation (AIV-P1-165 §15): copy follows the plain-words pass ("scoring guide", "evidence score", provenance in
// plain words, "N of 100"), not the artboard's terms.

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, ScoreWithUncertainty, Skeleton, ValueBasis, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { evidenceAnchor, profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { MAX_COMPARE, MIN_COMPARE, compareHref } from '@/features/compare/domain/compare.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { scorecardHref } from '@/features/interviews/domain/interviews.ts';
import { packHref } from '@/features/ranking/domain/pack.ts';
import type {
  ClientLinks,
  DecisionPackView,
  FactsView,
  HireView,
  NoteView,
  PackPage,
  RecordView,
  ScoreNow,
  ShareView,
} from '../domain/pack.ts';
import type { ResultsView } from '../domain/resultsReport.ts';
import { Needs, SummaryText } from './CardSummary.tsx';
import { EmailResults, SentResults } from './EmailResults.tsx';
import { MemberFacts, PackNote } from './PackFacts.tsx';
import { DecisionChoice, RecordSection } from './RecordDecisions.tsx';
import { HireSection } from './RecordHire.tsx';
import { ClientLinksList, ClientSaid, ShareWithClient } from './ShareWithClient.tsx';
import { TopSummary } from './TopSummary.tsx';

// AIV-P2-010, AIV-P2-011: the decision pack, from the Pack artboard (docs/01-design/artboards/Pack.dc.html). Ported:
// the pack's name, "prepared <date> · rubric vN", "What the job needs" and "Competencies and weights", one card per
// member with their backed score and claim range (as snapshotted when they joined), "Strengths, backed", "Outstanding
// risks", "Round 1 finding" and "Credalent's recommendation", "Back to ranking", and "Shared packs show evidence
// summaries and sources, not raw files. N other candidates stay in the ranking and can be added to a later pack.".
// Added beyond the artboard: "Added by <who added them> on <date>" under each member (AIV-P1-139); the basis "Observed"
// (AGENTS.md 1.7); under each statement the excerpt it quotes, highlighted as cited evidence, or for the candidate's
// own words (a CV) under the shared "Claim" tag and never highlighted (AGENTS.md 1.6), with its source linked to the
// item on the candidate's profile, or "Source: the assessment" (the ticket: every sentence links to its evidence); "Preparing
// summary" while the worker writes a card, and "Summary unavailable" with the assessment's own strengths when no
// answer with valid citations came; and the empty pack's line. The recommendation is advice: the pack summary
// moves no stage; recorded decisions do, AIV-P2-012 (AGENTS.md 1.5).
// AIV-P1-165 section 13 adds: the cards in order of backed score under a top summary (TopSummary.tsx); "Prepared for
// <client>" on an agency's job; an empty pack that says how to add candidates and offers "Go to ranking"; one cited
// excerpt and numbered sources per section, and no empty "Round 1 finding" (CardSummary.tsx).
// AIV-P1-287 adds, beyond the artboard: under the score, the current backed score when it differs from the snapshot
// ("31 now · 0 when added on 6 Dec"), its cause and the Observed marker; under each name, the submitted scorecards by
// round, each linked to its scorecard by its interviewer's name, with their recommendation for a reader who may see
// that scorecard (no overall rating: a scorecard has none), or "No scorecard submitted yet"; and under
// "What the job needs", the must-haves with the level each needs, or "This job has no must-haves".
// Deviations:
// - the name is an h2 under the shared job header, whose h1 is the job and whose breadcrumb is Jobs / job (AIV-P1-011),
//   and each member's name an h3;
// - the subtitle leaves out "for the Head of Engineering": the hiring owner's job title is not stored;
// - "What the role needs" reads "What the job needs": the copy rules never call a job a role (packages/i18n copy test);
// - the card's sentences are the model's (decisions.summariseMember), cited and checked in code, so they word things
//   their own way rather than as the artboard's examples;
// - the Round 1 finding is what the interview notes say; the score change sits under the score instead ("31 now · 0
//   when added", AIV-P1-287), comparing the snapshot with the current result rather than with an earlier one;
// - the recommendation reads "advance" or "hold" (decided in code from the snapshot), then "and look into <focus> next"
//   with the gap the model names ("Product judgement"), not "probe cost in Round 2"; "hold" is not on the artboard,
//   which only shows advance (Credalent never recommends rejecting: AGENTS.md 1.6);
// - "Credalent's recommendation" reads "Credalent's suggestion:", marked "Prepared with Credalent · A person decides."
//   (AIV-P1-471: an AI suggestion is never labelled the recruiter's own), with each submitted scorecard's recommendation
//   beside it, "Round 1 interviewer: Recommend for the Round 2 shortlist", for a reader who may see that scorecard;
// - the decision choices and "Record the decision" (AIV-P2-012) are in RecordDecisions.tsx, with their deviations, and
//   "Record the hire" once decided (AIV-P2-032) in RecordHire.tsx;
// - "Open comparison" shows for a pack of 2 to 10 candidates, what one comparison holds (AIV-P1-047);
// - "Preview the client view" opens the branded preview inside Credalent; "Share with client" beside it and the pack's
//   client links (AIV-P2-013) are in ShareWithClient.tsx, with their deviations;
// - "Email the results" beside it and the list of results emailed (AIV-P1-306) are in EmailResults.tsx, with theirs;
// - the cards' padding is the shared Card's 16 px, not 24 px;
// - no "Decision packs" sidebar count: that item waits behind its flag for the packs list (AIV-P2-E02, #19);
// - no Credalent assistant panel: the assistant is AIV-P2-028 (#142);
// - "Note for the hiring owner" above the members and "Add what you know" on each, for admins and recruiters
//   (AIV-P1-174), are not on the artboard: PackFacts.tsx lists their deviations;
// - "Outstanding risks" lists one risk per open gap (decisions.summariseMember@6, AIV-P2-093), so a card may show
//   several where the artboard draws one sentence: leaving a gap off hid the heaviest one (owner decision on #676, 30 Nov).

/**
 * `record`: the recruiter's choices and "Record decisions" (AIV-P2-012); without it the choices are read-only.
 * `note` and `facts`: the recruiter's forms (AIV-P1-174), shown only when the pack says the reader may write them.
 */
export function DecisionPack({
  view,
  record,
  note,
  facts,
  share,
  hire,
}: {
  view: DecisionPackView;
  record?: RecordView;
  /** "Record hire" for a recruiter or an admin once the pack is decided (AIV-P2-032); without it the hires are read-only. */
  hire?: HireView;
  note?: NoteView;
  facts?: FactsView;
  /** "Share with client" and the client links (AIV-P2-013), for a reader who may share. */
  share?: { view: ShareView; links: ClientLinks; results: ResultsView } | undefined;
}) {
  const t = useTranslations();
  if (view.status === 'loading')
    return (
      <div className="flex flex-col gap-3 self-stretch" aria-busy="true">
        <span className="sr-only">{t('decisionPack.loading')}</span>
        <Skeleton className="h-7 w-80" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  if (view.status === 'error')
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p className="text-body text-text">{t('decisionPack.error')}</p>
        <Button onClick={view.onRetry}>{t('ranking.retry')}</Button>
      </div>
    );
  return <Pack pack={view.pack} record={record} hire={hire} note={note} facts={facts} share={share} />;
}

function Pack({
  pack,
  record,
  hire,
  note,
  facts,
  share,
}: {
  pack: PackPage;
  record: RecordView | undefined;
  hire: HireView | undefined;
  note: NoteView | undefined;
  facts: FactsView | undefined;
  share: { view: ShareView; links: ClientLinks; results: ResultsView } | undefined;
}) {
  const t = useTranslations();
  const names = new Map(pack.members.map((m) => [m.candidateId, m.name ?? t('ranking.unnamed')] as const));
  // Read-only once recorded, before the page is read again too, and for anyone but a recruiter or an admin.
  const readOnly = pack.decided !== null || !pack.mayDecide || Boolean(record?.recordedAt);
  // jobPageHref builds the path from the job id, which typed routes cannot check.
  const ranking = (label: string, variant: 'primary' | 'secondary') => (
    <Link href={jobPageHref(pack.jobId, 'candidates') as Route} className={`self-start ${buttonClassName(variant)}`}>
      {label}
    </Link>
  );
  return (
    <section aria-labelledby="pack-title" className="flex flex-col gap-4 self-stretch">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="pack-title" className="text-card text-text">
            {t('decisionPack.title', { name: pack.name, job: pack.job })}
          </h2>
          <p className="text-meta text-text-2">
            {pack.rubricVersion === null
              ? t('decisionPack.prepared', { date: pack.preparedAt })
              : t('decisionPack.preparedOn', { date: pack.preparedAt, version: pack.rubricVersion })}
          </p>
          {pack.client && (
            <p className="text-meta text-text-2">{t('decisionPack.preparedFor', { client: pack.client })}</p>
          )}
        </div>
        {/* packHref and compareHref build their paths from opaque ids, which typed routes cannot check. */}
        <div className="flex flex-wrap gap-2">
          {pack.members.length >= MIN_COMPARE && pack.members.length <= MAX_COMPARE && (
            <Link
              href={
                compareHref(
                  pack.jobId,
                  pack.members.map((m) => m.candidateId),
                ) as Route
              }
              className={buttonClassName('secondary')}
            >
              {t('decisionPack.openComparison')}
            </Link>
          )}
          <Link href={`${packHref(pack.jobId, pack.packId)}/preview` as Route} className={buttonClassName('secondary')}>
            {t('decisionPack.openPreview')}
          </Link>
          {share && pack.members.length > 0 && (
            <ShareWithClient
              view={share.view}
              links={share.links}
              pack={{
                job: pack.job,
                count: pack.members.length,
                competencies: pack.role?.competencies.length ?? 0,
              }}
            />
          )}
          {share && pack.members.length > 0 && <EmailResults view={share.results} links={share.links} />}
        </div>
      </div>
      {share && <ClientLinksList view={share.view} links={share.links} />}
      {share && share.links.results.length > 0 && <SentResults results={share.links.results} />}
      {pack.role && (
        <Card>
          <div className="flex flex-wrap gap-x-10 gap-y-5">
            <div className="flex min-w-0 flex-[2_1_380px] flex-col gap-2">
              <h3 className="text-section text-text">{t('decisionPack.role.needs')}</h3>
              {pack.role.successStatement && <p className="text-body text-text-2">{pack.role.successStatement}</p>}
              {/* The must-haves and the level each needs (AIV-P1-287), so the box is never empty. */}
              {pack.role.mustHaves.length ? (
                <ul aria-label={t('decisionPack.role.mustHaves')} className="flex flex-col gap-1 text-body text-text">
                  {pack.role.mustHaves.map((c) => (
                    <li key={c.name}>{t('decisionPack.role.mustHave', { name: c.name, level: c.levelNeeded })}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-body text-text-2">{t('decisionPack.role.noMustHaves')}</p>
              )}
            </div>
            <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-2">
              <h3 className="text-section text-text">{t('decisionPack.role.weights')}</h3>
              <p className="text-meta text-text-2 tabular-nums">
                {pack.role.competencies
                  .map((c) => t('decisionPack.role.weight', { name: c.name, weight: c.weightPercent }))
                  .join(' · ')}
              </p>
            </div>
          </div>
        </Card>
      )}
      {pack.members.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-body text-text">{t('decisionPack.empty')}</p>
          {ranking(t('decisionPack.toRanking'), 'primary')}
        </div>
      ) : (
        <>
          <TopSummary members={pack.members} />
          {pack.mayPrepare && note && <PackNote view={note} />}
          {pack.members.map((m) => (
            <Member key={m.candidateId} jobId={pack.jobId} member={m}>
              {pack.mayPrepare && facts && (
                <MemberFacts view={facts} member={m} name={names.get(m.candidateId) ?? ''} />
              )}
              {share && <ClientSaid links={share.links} candidateId={m.candidateId} />}
              <DecisionChoice
                member={m}
                name={names.get(m.candidateId) ?? ''}
                record={record}
                readOnly={readOnly}
                next={pack.nextRound}
              />
            </Member>
          ))}
        </>
      )}
      {pack.members.length > 0 && <RecordSection pack={pack} record={record} names={names} />}
      {pack.decided && <HireSection pack={pack} hire={hire} names={names} />}
      <p className="flex flex-wrap items-center gap-2 text-meta text-text-2">
        <ValueBasis basis="observed" label={t('ranking.observed')} />
        {t('decisionPack.basis')}
      </p>
      <p className="text-meta text-text-2">{t('decisionPack.others', { count: pack.others })}</p>
      {pack.members.length > 0 && ranking(t('decisionPack.back'), 'secondary')}
    </section>
  );
}

function Member({
  jobId,
  member: m,
  children,
}: {
  jobId: string;
  member: PackPage['members'][number];
  children: ReactNode;
}) {
  const t = useTranslations();
  const titleId = `member-${m.candidateId}`;
  const profile = profileHref(m.candidateId, jobId);
  return (
    <section aria-labelledby={titleId}>
      <Card>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <span className="flex flex-[1_1_200px] flex-col">
              <h3 id={titleId} className="text-section text-text">
                {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
                <Link href={profile as Route} className="underline-offset-2 hover:underline">
                  {m.name ?? t('ranking.unnamed')}
                </Link>
              </h3>
              {m.added && (
                <span className="text-meta text-text-2">
                  {t('decisionPack.addedBy', { name: m.added.by, date: m.added.at })}
                </span>
              )}
            </span>
            <span className="max-w-80 min-w-60 flex-[1_1_240px]">
              <ScoreWithUncertainty
                compact
                backed={m.backedScore}
                upTo={m.upperBound}
                backedLabel={(backed) => t('score.backed', { backed })}
                captionLabel={(backed, upTo) => t('score.backedUpToCompact', { backed, upTo })}
                upToLabel={(upTo) => t('score.upToCompact', { upTo })}
                scaleLabel={(score) => t('score.ofHundred', { score })}
                unavailableLabel={t('score.unavailable')}
              />
              {m.now && <ScoreNowLine now={m.now} joined={m.backedScore} added={m.added?.at ?? null} />}
            </span>
          </div>
          <Interviews scorecards={m.scorecards} />
          {m.summary.status === 'ready' ? (
            <SummaryText
              summary={m.summary.summary}
              labels={{
                strengths: t('decisionPack.summary.strengths'),
                risks: t('decisionPack.summary.risks'),
                recommendation: t('decisionPack.summary.suggestion'),
              }}
              interviewers={m.scorecards.flatMap((s) =>
                s.recommendation
                  ? [
                      {
                        interviewId: s.interviewId,
                        text: t('decisionPack.summary.interviewer', {
                          round: s.roundName ?? t('interviews.roundNumber', { n: s.round }),
                          recommendation: t(`scorecard.recommendations.${s.recommendation}`, { round: s.round }),
                        }),
                      },
                    ]
                  : [],
              )}
              // A source opens its evidence item on the profile, by opaque id; the assessment's facts open the profile.
              hrefFor={(itemId) => (itemId ? `${profile}#${evidenceAnchor(itemId)}` : profile)}
            />
          ) : m.summary.status === 'preparing' ? (
            <output className="block text-body text-text-2">{t('decisionPack.summary.preparing')}</output>
          ) : (
            <>
              <p className="text-body text-text-2">{t('decisionPack.summary.unavailable')}</p>
              <Needs
                title={t('decisionPack.summary.strengths')}
                rows={m.summary.strengths}
                empty={t('decisionPack.preview.noStrengths')}
              />
            </>
          )}
          {children}
        </div>
      </Card>
    </section>
  );
}

/**
 * The member's interview result (AIV-P1-287): per round, its submitted scorecards and who submitted each, linked to the
 * scorecard, with the interviewer's own recommendation when the reader may see it. Deviation: no overall rating, which
 * a scorecard does not have (it rates each competency).
 */
function Interviews({ scorecards }: { scorecards: PackPage['members'][number]['scorecards'] }) {
  const t = useTranslations('decisionPack.interviews');
  const tRound = useTranslations('interviews');
  const tRecommend = useTranslations('scorecard.recommendations');
  const rounds = [...new Set(scorecards.map((s) => s.round))];
  if (!rounds.length) return <p className="text-meta text-text-2">{t('none')}</p>;
  return (
    <ul aria-label={t('label')} className="flex flex-col gap-1 text-body text-text">
      {rounds.map((round) => {
        const inRound = scorecards.filter((s) => s.round === round);
        const name = inRound[0]?.roundName ?? tRound('roundNumber', { n: round });
        return (
          <li key={round}>
            {t('round', { round: name, count: inRound.length })}
            {inRound.map((s) => (
              // A separator before each interviewer, so a screen reader never runs the names together.
              <span key={s.interviewId}>
                {t('separator')}
                {/* scorecardHref builds the path from an opaque id, which typed routes cannot check. */}
                <Link href={scorecardHref(s.interviewId) as Route} className="underline underline-offset-2">
                  {s.by ?? t('unknown')}
                </Link>
                {s.recommendation &&
                  t('recommendation', {
                    recommendation: tRecommend(s.recommendation, { round: s.round }),
                  })}
              </span>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * "31 now · 0 when added on 6 Dec · Changed by: Round 1 scorecard" (AIV-P1-287): the current backed score beside the snapshot the
 * card draws, and what changed it. The snapshot stays the pack's record; the current one is observed now.
 */
function ScoreNowLine({ now, joined, added }: { now: ScoreNow; joined: number; added: Date | null }) {
  const t = useTranslations('decisionPack.now');
  const tRound = useTranslations('interviews');
  const cause =
    now.cause &&
    (now.cause.kind === 'interview'
      ? t('cause.interview', { round: now.cause.roundName ?? tRound('roundNumber', { n: now.cause.round }) })
      : t(`cause.${now.cause.kind}`));
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 text-meta text-text-2">
      <span className="font-semibold text-text tabular-nums">
        {added
          ? t('line', { now: now.backedScore, joined, date: added })
          : t('lineUndated', { now: now.backedScore, joined })}
      </span>
      {cause && <span>{t('because', { cause })}</span>}
      <ValueBasis basis="observed" label={t('observed')} />
    </span>
  );
}
