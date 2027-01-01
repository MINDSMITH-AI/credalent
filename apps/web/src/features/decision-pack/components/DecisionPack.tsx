'use client';
// AIV-P1-551 (redesign of the recruiter's pack, from the approved agency reference's Recruiter view): a compact overview
// (PackHeader.tsx) with the actions and the note, one list of the candidates (PackMember.tsx: snapshot and current score
// labelled, the decision on the row, "Why" collapsed), "Record decisions" and "Record the hire" as before, then one card
// of collapsed sections: "Scoring guide" and "Links and access" (the client links, their expiry and revocation history,
// "Revoke link" and the results emailed). Deviations from AIV-P1-515 below, each with its reason:
// - the three summary cards and the top summary are gone from this page: the overview's facts and the candidate list
//   say the same once (the hiring owner's preview keeps the top summary, PackPreview.tsx);
// - the workspace's BrandBar no longer heads the page: the overview's chip shows the tile and name (ADR-016: the
//   recruiter app stays Credalent Blue);
// - "What the job needs" and the weights moved from their own card into the collapsed "Scoring guide".
// Earlier (AIV-P1-515): ported to the Credalent Blue artboard R-Pack 6.3 (docs/01-design/artboards/R-Pack.dc.html): "You record
// each decision. Credalent only suggests." under the title, the assistant strip, three summary cards with their tiles
// ("What the job needs", "N candidates" with the decisions so far, "Client sees scores and evidence" with "Preview the
// client view"), and per member a card with the Ring (backed solid, claims dotted), "N strengths", "N risks", the
// latest round's scorecards as a chip, the decision segments beside them and "Why" below. Deviations, each with its reason:
// - no "Download PDF": Credalent makes no PDF of a pack (a link can be revoked and expire; a file cannot, epic #958);
// - "Send to client" is the existing "Share pack" dialog (AIV-P1-268 keeps it), secondary: the view's one primary
//   button is "Record decisions", the decision the person makes (AGENTS.md 1.5);
// - the assistant strip has no mono tool name: no MCP tool acts on a pack yet (the artboard's "pack" is not one), and
//   its question opens Ask Credalent (`onAsk`, from useAskAssistant), and a member who may not ask sees no strip;
// - "N strengths" and "N risks" count the cited summary's statements, shown only once that summary is ready; the round
//   chip names the latest round and its submitted scorecards ("Round 1: 2 scorecards"), not "shown": the finding
//   itself is under "Why", cited;
// - the decision is the shared SegmentedControl with its visible legend and the next round's name ("Advance to Round
//   2"), nothing chosen at first (AGENTS.md 1.5);
// - "Why" opens by default and holds the interview results, the cited summary with its sources and the violet
//   "Credalent suggests" note, so the evidence is read before deciding (AGENTS.md 1.6); the artboard draws it closed
//   with three chips;
// - the must-haves, success statement and weights stay in their own card under the summary cards (AIV-P1-287);
// - the "N candidates" card counts recorded decisions only ("No decisions recorded yet" until then), never a choice
//   not yet recorded (AGENTS.md 1.5, 1.7);
// - no avatar beside each name: Avatar is not in @credalent/ui yet, an open #1461 item;
// - the summary cards' list and eye icons are lucide-react's ListChecks and Eye (the artboard draws its own);
// - the Ring is 112 px (the shared Ring's summary size), not 88 px, and the tiles the shared Tile's 40 px, not 48 px.
// Deviation (AIV-P1-165 §15): copy follows the plain-words pass ("scoring guide", "evidence score", provenance in
// plain words, "N of 100"), not the artboard's terms.

import { useTranslations } from '@credalent/i18n/react';
import { Accordion, Agent, Button, Card, Empty, Skeleton, ValueBasis, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { BrandingView } from '@/features/branding';
import { MAX_COMPARE, MIN_COMPARE, compareHref } from '@/features/compare/domain/compare.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import type {
  ClientLinks,
  DecisionPackView,
  FactsView,
  HireView,
  HoldView,
  NoteView,
  PackPage,
  RecordView,
  ShareView,
} from '../domain/pack.ts';
import type { ResultsView } from '../domain/resultsReport.ts';
import { EmailResults } from './EmailResults.tsx';
import { HoldSection } from './DecideHold.tsx';
import { MemberFacts } from './PackFacts.tsx';
import { PackHeader } from './PackHeader.tsx';
import { PackMember } from './PackMember.tsx';
import { DecisionChoice, RecordSection } from './RecordDecisions.tsx';
import { HireSection } from './RecordHire.tsx';
import { ClientSaid, LinkedOnce, LinkSent, LinksAndAccess, ShareWithClient } from './ShareWithClient.tsx';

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
// that scorecard (no overall rating: a scorecard has none), or "No scorecard submitted yet" (a round scored before its
// time says so instead, AIV-P1-774); and under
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
  hold,
  branding,
  onAsk,
}: {
  view: DecisionPackView;
  /** Opens Ask Credalent with the strip's question (useAskAssistant); without it no strip is drawn. */
  onAsk?: ((question: string) => void) | undefined;
  record?: RecordView;
  /** "Record hire" for a recruiter or an admin once the pack is decided (AIV-P2-032); without it the hires are read-only. */
  hire?: HireView;
  /** The final decision on a held candidate (AIV-P1-515), for a recruiter or an admin. */
  hold?: HoldView;
  note?: NoteView;
  facts?: FactsView;
  /** "Share with client" and the client links (AIV-P2-013), for a reader who may share. */
  share?: { view: ShareView; links: ClientLinks; results: ResultsView } | undefined;
  /** The workspace's branding, for the overview's chip (AIV-P1-551). */
  branding?: BrandingView | undefined;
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
  return (
    <Pack
      pack={view.pack}
      record={record}
      hire={hire}
      hold={hold}
      note={note}
      facts={facts}
      share={share}
      branding={branding}
      onAsk={onAsk}
    />
  );
}

function Pack({
  pack,
  record,
  hire,
  hold,
  note,
  facts,
  share,
  branding,
  onAsk,
}: {
  pack: PackPage;
  record: RecordView | undefined;
  hire: HireView | undefined;
  hold: HoldView | undefined;
  note: NoteView | undefined;
  facts: FactsView | undefined;
  share: { view: ShareView; links: ClientLinks; results: ResultsView } | undefined;
  branding: BrandingView | undefined;
  onAsk: ((question: string) => void) | undefined;
}) {
  const t = useTranslations();
  const names = new Map(pack.members.map((m) => [m.candidateId, m.name ?? t('ranking.unnamed')] as const));
  // Read-only once recorded, before the page is read again too, and for anyone but a recruiter or an admin.
  // An in-house pack goes to its hiring owner; only an agency's names a client (AIV-P1-165).
  const draftNote = t('decisionPack.agent.draftNote', { agency: pack.client ? 'yes' : 'no' });
  const readOnly = pack.decided !== null || !pack.mayDecide || Boolean(record?.recordedAt);
  // jobPageHref builds the path from the job id, which typed routes cannot check.
  const ranking = (label: string, variant: 'primary' | 'secondary') => (
    <Link href={jobPageHref(pack.jobId, 'candidates') as Route} className={`self-start ${buttonClassName(variant)}`}>
      {label}
    </Link>
  );
  const shared = share && pack.members.length > 0;
  return (
    <section aria-labelledby="pack-title" className="flex flex-col gap-4 self-stretch">
      <PackHeader
        pack={pack}
        branding={branding}
        note={note}
        actions={
          <>
            {/* compareHref builds its path from opaque ids, which typed routes cannot check. */}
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
            {shared && (
              <ShareWithClient
                view={share.view}
                links={share.links}
                pack={{
                  job: pack.job,
                  count: pack.members.length,
                  competencies: pack.role?.competencies.length ?? 0,
                  decided: pack.decided !== null,
                  preparing: pack.members.flatMap((m) =>
                    m.summary.status === 'preparing' ? [m.name ?? t('ranking.unnamed')] : [],
                  ),
                }}
              />
            )}
            {shared && <EmailResults view={share.results} links={share.links} />}
          </>
        }
      />
      {onAsk && (
        <Agent
          prompt={t('decisionPack.agent.prompt')}
          suggestions={[{ id: draftNote, label: draftNote }]}
          onSelect={onAsk}
        />
      )}
      {share && <LinkSent view={share.view} />}
      {share && <LinkedOnce view={share.view} />}
      {pack.members.length === 0 ? (
        <Card flush>
          <Empty level={2} title={t('decisionPack.empty')} action={ranking(t('decisionPack.toRanking'), 'primary')} />
        </Card>
      ) : (
        <Card as="section" aria-labelledby="pack-candidates" flush>
          <div className="flex flex-col gap-1 px-6 pt-4 pb-3">
            <h3 id="pack-candidates" className="font-display text-card text-text">
              {t('decisionPack.snapshot.title')}
            </h3>
            <p className="text-meta text-text-2">{t('decisionPack.snapshot.hint')}</p>
          </div>
          <ul className="divide-y divide-border border-t border-border">
            {pack.members.map((m) => (
              <PackMember
                key={m.candidateId}
                jobId={pack.jobId}
                member={m}
                decision={
                  <DecisionChoice
                    member={m}
                    name={names.get(m.candidateId) ?? ''}
                    record={record}
                    readOnly={readOnly}
                    next={pack.nextRound}
                  />
                }
              >
                {pack.mayPrepare && facts && (
                  <MemberFacts view={facts} member={m} name={names.get(m.candidateId) ?? ''} />
                )}
                {share && <ClientSaid links={share.links} candidateId={m.candidateId} />}
              </PackMember>
            ))}
          </ul>
        </Card>
      )}
      {pack.members.length > 0 && <RecordSection pack={pack} record={record} names={names} />}
      {pack.decided && hold && <HoldSection pack={pack} hold={hold} names={names} />}
      {pack.decided && <HireSection pack={pack} hire={hire} names={names} />}
      {(pack.role || share) && (
        <Card flush contentClassName="[&>*:first-child]:border-t-0">
          {pack.role && <ScoringGuide role={pack.role} />}
          {share && <LinksAndAccess view={share.view} links={share.links} />}
        </Card>
      )}
      <p className="flex flex-wrap items-center gap-2 text-meta text-text-2">
        <ValueBasis basis="observed" label={t('ranking.observed')} />
        {t('decisionPack.basis', { interviews: pack.members.some((m) => m.countsInterviews) ? 'yes' : 'no' })}
      </p>
      <p className="text-meta text-text-2">{t('decisionPack.others', { count: pack.others })}</p>
      {pack.members.length > 0 && ranking(t('decisionPack.back'), 'secondary')}
    </section>
  );
}

/** "Scoring guide": the success statement, the must-haves with their levels and the weights, collapsed by default. */
function ScoringGuide({ role }: { role: NonNullable<PackPage['role']> }) {
  const t = useTranslations('decisionPack');
  const tp = useTranslations('proficiency');
  return (
    <Accordion
      title={t('guide.title')}
      meta={t('guide.meta', { count: role.competencies.length, mustHaves: role.mustHaves.length })}
      toggleLabel={t('guide.show')}
    >
      <h3 className="font-display text-card text-text">{t('role.needs')}</h3>
      {role.successStatement && <p className="text-body text-text-2">{role.successStatement}</p>}
      {/* The must-haves and the level each needs (AIV-P1-287), so the box is never empty. */}
      {role.mustHaves.length ? (
        <ul aria-label={t('role.mustHaves')} className="flex flex-col gap-1 text-body text-text">
          {role.mustHaves.map((c) => (
            <li key={c.name}>{t('role.mustHave', { name: c.name, level: tp('level', { level: c.levelNeeded }) })}</li>
          ))}
        </ul>
      ) : (
        <p className="text-body text-text-2">{t('role.noMustHaves')}</p>
      )}
      <h3 className="font-display text-card text-text">{t('role.weights')}</h3>
      <p className="text-meta text-text-2 tabular-nums">
        {role.competencies.map((c) => t('role.weight', { name: c.name, weight: c.weightPercent })).join(' · ')}
      </p>
    </Accordion>
  );
}
