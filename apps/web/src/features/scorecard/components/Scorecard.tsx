'use client';
// Deviation (AIV-P1-165 §15): copy follows the plain-words pass ("scoring guide", "evidence score", provenance in
// plain words, "N of 100"), not the artboard's terms.

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  MARKS,
  NOTE_MAX,
  notAssessed,
  RATINGS,
  RECOMMENDATIONS,
  type Mark,
  type Rating,
  type Recommendation,
  type ScorecardDraft,
} from '@credalent/interviews';
import {
  Accordion,
  Agent,
  Breadcrumb,
  Button,
  Card,
  CheckIcon,
  Chip,
  ClockIcon,
  Empty,
  EvidenceHighlight,
  Label,
  PageHeader,
  PreviewConfirmCard,
  RadioGroup,
  SegmentedControl,
  SuccessBanner,
  Textarea,
  ValueBasis,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { PLAIN_TRAIL as PLAIN, type Trail } from '@/features/interviews/domain/origin.ts';
import { trailItems } from './trailItems.tsx';
import { FindingLines, LimitLine, Standing, type Finding } from '@/features/evidence-profile';
import { formatScore, scoreOf } from '@/features/ranking/domain/score.ts';
import type { ScorecardCompetency, ScorecardData, SubmitOutcome } from '../domain/scorecard.ts';

// AIV-P1-514: R-Scorecard.dc.html (Credalent Blue): the head, the assistant strip, then two columns: the
// competencies (each with "Claim to test" or "Unassessed", its questions, what to look for, the rating segments and the
// note) and, beside them, "Score if you submit now" (ScoreEffect) over "Your recommendation" with "You record the
// outcome. Submitting is logged." and "Submit scorecard". Deviations from R-Scorecard, besides those below:
// - "Save draft" reads "Save and close": the draft already saves itself after each change, and the button closes;
// - the rating's third segment reads "Clearly shown" and the note's label "What you saw or heard", not "Shown" and
//   "Notes": the audit trail, the evidence profile and the assessment use those words for the same stored rating;
// - the recommendations are the stored three, worded as a person's recommendation ("Recommend for the Round 2
//   shortlist"), as radios, not the segments "Advance", "Hold", "Do not advance": nothing advances by itself
//   (AGENTS.md 1.5), and the long words do not fit segments;
// - the assistant strip names `get_interview_links` and suggests nothing: "Suggest a follow-up to her last answer"
//   needs the call's transcript, which the assistant does not read; it shows only to who may ask;
// - the rounds, the scale card, the meeting summary, the live task and the audit trail stay (earlier tickets below);
// - a competency with stored evidence behind it shows its strength (Standing) where the artboard has no chip.
// AIV-P2-004: the Interview artboard (docs/01-design/artboards/Interview.dc.html): breadcrumb, title, subtitle and "Save
// and close"; the rounds; one card per competency to investigate with its evidence, questions, rating and note; and
// "Your recommendation" with "Submit scorecard".
// Deviations, each for the ticket, a rule, the data or a later ticket:
// - the rating is a radio group drawn as segments (the shared SegmentedControl), not four toggle buttons: the ticket's
//   Gherkin asks for a labelled radio group, and its legend names the competency for a screen reader;
// - "Not asked" and "Not answered" under each question, "Not assessed in this round · stays a gap" and the disabled
//   rating are the ticket's, not the artboard's. A pressed mark (Not asked, Not answered or Answered) is ink with a tick, never colour alone;
// - a competency with no suggested question says so, links to the evidence profile where questions are suggested, and
//   offers the two marks for "Your own questions on this competency", so it can be recorded as not tested;
// - the questions are the stored suggested ones (AIV-P1-113, owner decision 24 Nov 2026), each with "A strong answer
//   shows" and "A weak answer shows"; once the worker has stored the interview's guide (AIV-P2-003) they are the guide's,
//   with "What the candidate is told", its optional live task (time, AI-use policy, the words it probes) or "No live
//   task for this competency", and "Round 1 guide generated from 2 evidence gaps." above the cards, not in the "Audit
//   trail" card, which reads score changes only (the entry is in the audit log). This page asks for no questions
//   itself: it makes no AI call;
// - the evidence is each cited item's own words on a line, not a sentence written around them, with an item's own
//   strength and tag when weaker than the row's, the sources and the "Limit:" lines, as on the evidence profile
//   (AIV-P1-045): the evidence contract holds the exact words and nothing writes prose about them;
// - only an item behind the proven level is highlighted. The artboard and the ticket's Gherkin highlight the CV line
//   "raised answer accuracy from 71% to 88%", a claim; here a claim's words are shown plain, whatever its strength
//   (AGENTS.md 1.6, the merged rule of AIV-P1-045 and AIV-P1-113);
// - a source backed by an uploaded file is a link for admins and recruiters only; an interviewer or hiring owner reads
//   its name (AGENTS.md 1.9);
// - "Score if you submit now" (was "Effect on the assessment") is a slot (`effect`) at the top of the right column:
//   the live preview (AIV-P2-005) has its own controller and component, `ScoreEffect`;
// - the evidence states its limit once and a claim reads "Claim only" in neutral ink, as on the profile; the rounds
//   read "Round 1", "Round 2" and "Round 3", the subtitle no longer says "structured screen", and the notes placeholder
//   is "What the candidate said or did", where the artboard draws "Evidence, not impressions" (AIV-P1-165 §11, §12);
// - "Submit scorecard" (AIV-P2-006) first checks that at least one competency is rated or marked as not tested (rate
//   only what was tested, AIV-P1-165 §12) and that each rating has a note (kept with it, logged with any change it
//   makes, and the words its evidence cites), saying which is not and moving the focus to the first; a Not shown with
//   no note reads "Write what you asked and what was missing." (AIV-P1-274, owner decision of 5 Dec 2026: it is the one
//   rating that lowers evidence; the artboard draws no error under a note), and is
//   disabled while the preview of the current ratings is on its way, so what is applied is what the person saw. Under
//   "Scorecard submitted and logged" its name is the candidate's full name, not the first name. While the preview of
//   the ratings is on its way or unavailable a line under the button says why it waits (no preview, no submit,
//   AGENTS.md 1.5); a submitted scorecard keeps it disabled;
// - a line under "Submit scorecard" says what submitting does and that the recommendation changes no stage, which
//   the artboard leaves to the panel above (AGENTS.md 1.5: nothing applies unseen);
// - the confirmation is the shared SuccessBanner (ok tone, tick and words, a status region) with "See the ranking"
//   inline, as the artboard's `note note-ok`; the other outcomes ("Not submitted…", "Already submitted") are plain
//   text in a status region. The ticket's "Your ratings are saved; try again." reads "Your ratings are saved. Try
//   again.": the catalogue has no semicolons;
// - a note is at most 1,000 characters, with its count under it: the assessment logs it as the change's reason, which
//   takes no more;
// - the "Audit trail" card is a slot (`audit`) under "Your recommendation": the candidate's score history for the job
//   from the audit log (`score.changed`), the evidence profile's ScoreHistory with who made each change (AIV-P1-046);
// - the draft saves itself a moment after each change, with "Saving your draft…" and "Draft saved…" beside "Save and
//   close" (the ticket), which is a button that saves and then opens Interviews, not a plain link;
// - a member who is not the interviewer or an admin, and anyone once the interview is completed or cancelled, reads the
//   page with every control disabled and a line saying why: the artboard draws only the interviewer's view;
// - "Evidence assessed" carries its basis marker, "Observed" or "Not yet available" (AGENTS.md 1.7), and a round before
//   the current one reads "Earlier round": the artboard draws Round 1 only; once this scorecard is submitted its round
//   reads "Done: scorecard submitted" with a tick, not "Current round" (AIV-P1-279);
// - the time reads "Today, 14:00" or "18 Nov, 14:00", the catalogue's one format (`interviews.when`), not "today, 14:00";
// - the recommendations name the round after this one ("Round 2 shortlist" on Round 1), or "the next stage";
// - `children` is a slot for a sibling panel on this page (the meeting summary, AIV-P1-115), the first field of the left
//   column (AIV-P1-387), after the one scale card that defines what each answer does; "Your recommendation" and "Submit
//   scorecard" follow the competencies. While that panel's preview card is open (`quietSubmit`) or the submit's own
//   preview card is (`confirming`), "Submit scorecard" is a default button, so the card's button is the view's one
//   primary button (DESIGN.md). "Submit scorecard" opens that preview; only its
//   Confirm submits (AGENTS.md 1.5);
// - the positive mark "Asked and answered" sits beside "Not asked" and "Not answered"; "Strongly shown" reads as Medium
//   evidence, not the ticket's Strong, as one interviewer's word is never a second source (AGENTS.md 1.6);
// - the subtitle is the 14/20 px body size, not 15/22 px, and the card padding is the shared Card's 16 px, not 20 px:
//   the tokens and @credalent/ui have neither;
// - the assistant strip (AIV-P1-514) only names the tool, for who may ask; the drawer, sidebar, search and top bar are
//   the shell's;
// - AIV-P1-288: one line per rating says what it does, from the assessment's rule (RATING_TARGET), now once in the
//   scale card at the top, not under each competency (AIV-P1-387); a refused submit reads "Not submitted: N to fix" under the button with a list whose items take
//   the focus to each note, and "Draft saved" beside it: the artboard draws neither. The ticket's "recorded on the
//   scorecard; it does not raise…" reads with a full stop: the catalogue has no semicolons;
// - AIV-P1-473: after the round's own competencies (the claimed and the gaps it was planned on), "Other competencies in
//   this job" lists the rest of the scoring guide, collapsed, each with the same card and scale: the artboard draws the
//   planned ones only. Left unrated they change nothing, and "Submit anyway?" counts only the round's own. A rated one
//   opens the group on load. An interviewer's earlier Not shown reads "Interview finding · Not shown in Round 1" under
//   the evidence, as on the profile.

export type ScorecardHandlers = {
  draft: ScorecardDraft;
  saving: 'idle' | 'saving' | 'saved' | 'failed';
  /** "Submit scorecard" was chosen with nothing rated or marked as not tested. */
  blocked: boolean;
  noNote: string[];
  focusNote: string | null;
  outcome: SubmitOutcome | 'submitting' | null;
  /** Why submitting waits: the preview of the ratings now is on its way, or unavailable; null when it is ready. */
  previewBlock: 'pending' | 'unavailable' | null;
  onRate: (competencyId: string, rating: Rating) => void;
  onNote: (competencyId: string, note: string) => void;
  onMark: (competencyId: string, index: number, mark: Mark) => void;
  onRecommend: (recommendation: Recommendation) => void;
  onSaveAndClose: () => void;
  /** Saves the draft, then opens the page (the live page and back, AIV-P1-196). */
  onSaveAndGo: (href: string) => void;
  onSubmit: () => void;
  /** Every check passed and the preview card waits for the person (AIV-P1-387); `onConfirm` is the one path that submits. */
  confirming: boolean;
  onConfirm: () => Promise<void>;
  onCancelConfirm: () => void;
  /** "3 of 7 competencies are not rated. Submit anyway?" while it waits for the person (AIV-P1-172); null otherwise. */
  unrated: { count: number; of: number } | null;
  onRateThem: () => void;
  onSubmitAnyway: () => void;
  /** The ISO start of an interview that has not happened yet, while the ask "Submit the scorecard now?" waits (AIV-P1-487). */
  early: string | null;
  onNotYet: () => void;
  onSubmitNow: () => void;
};

export type ScorecardView =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | ({ status: 'ready' } & ScorecardData & ScorecardHandlers);

const svg = (path: ReactNode, strokeWidth = 2) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-3.5 flex-none"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {path}
  </svg>
);
const tick = <CheckIcon className="size-3.5 flex-none" />;
const claimIcon = <ClockIcon className="size-3.5 flex-none" />;
const unassessedIcon = svg(<circle cx="12" cy="12" r="9" strokeDasharray="3 3" />);
const linkIcon = svg(
  <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
);

/** The outcomes after which the scorecard is submitted. */
const DONE: readonly (SubmitOutcome | 'submitting')[] = ['updated', 'unchanged', 'already'];

export function Scorecard({
  view,
  children,
  effect,
  audit,
  confirmBody,
  quietSubmit = false,
  liveHref,
  trail = PLAIN,
  leaveBlocked = false,
  findings = new Map(),
  canAsk = false,
}: {
  view: ScorecardView;
  /** The member may ask Credalent (useAskAssistant is not null): the assistant strip shows. */
  canAsk?: boolean;
  /** Each competency's Not shown findings from the score history (AIV-P1-473). */
  findings?: ReadonlyMap<string, readonly Finding[]>;
  /** The meeting-summary panel: the first field of the form (AIV-P1-387). */
  children?: ReactNode;
  /** "Score if you submit now" (AIV-P2-005, AIV-P1-514), in the right column. */
  effect?: ReactNode;
  /** What the submit's preview card shows: the evidence the ratings add. */
  confirmBody?: ReactNode;
  /** "Audit trail" (AIV-P1-046), under "Your recommendation". */
  audit?: ReactNode;
  /** A preview card with its own primary button is open beside the form. */
  quietSubmit?: boolean;
  /** The live interview page (AIV-P1-196), for a video round still open; absent otherwise. */
  liveHref?: string;
  /** Where the page was opened from (AIV-P1-710): its breadcrumb steps; "Save and close" goes to its `back`. */
  trail?: Trail;
  /** A sibling panel is still changing the draft (a meeting-summary fill): leaving waits for it. */
  leaveBlocked?: boolean;
}) {
  const t = useTranslations();
  const timeZone = useTimeZone();
  if (view.status !== 'ready')
    return (
      <>
        <PageHeader
          breadcrumb={<Breadcrumb label={t('breadcrumb.label')} items={[t('shell.nav.interviews')]} />}
          title={t('scorecard.pageTitle')}
        />
        {view.status === 'loading' ? (
          <Card loading loadingLabel={t('scorecard.loading')} />
        ) : (
          <Card flush>
            <Empty
              level={2}
              title={t('errors.title')}
              error={{
                icon: <TriangleAlert aria-hidden="true" className="size-5" />,
                retryLabel: t('errors.retry'),
                onRetry: view.onRetry,
                lost: t('errors.nothingLost'),
              }}
            />
          </Card>
        )}
      </>
    );
  const name = view.candidate ?? t('interviews.unnamed');
  const round = view.roundName ?? t('interviews.roundNumber', { n: view.round });
  const others = view.competencies.filter((c) => c.other);
  // Just submitted here (announced); `view.submitted` alone is a scorecard reopened after its submit.
  const done = view.outcome !== null && DONE.includes(view.outcome);
  const submitted = view.submitted || done;
  const ranking = (
    // rankingHref builds the path from an opaque id, which typed routes cannot check.
    <Link href={view.rankingHref as Route} className="underline underline-offset-2">
      {t('scorecard.seeRanking')}
    </Link>
  );
  const at = view.scheduledAt && new Date(view.scheduledAt);
  const subtitle = [
    view.job,
    at
      ? t(view.today ? 'interviews.when.today' : 'interviews.when.at', { at, zone: zoneLabel(timeZone) })
      : t('interviews.when.none'),
    view.interviewer === null ? t('scorecard.interviewerYou') : t('scorecard.interviewer', { name: view.interviewer }),
  ].join(' · ');
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb.label')}
            items={[
              ...trailItems(trail, {
                jobs: t('shell.nav.jobs'),
                interviews: t('shell.nav.interviews'),
                candidates: t('shell.nav.candidates'),
                job: view.job,
                candidate: name,
              }),
              t('scorecard.crumb', { name, round }),
            ]}
          />
        }
        title={t('scorecard.title', { name, round })}
        description={subtitle}
        actions={
          view.canEdit && (
            <div className="flex flex-wrap items-center gap-3">
              {/* Stays mounted so the change of its text is announced. */}
              <output className="text-meta text-text-2">
                {view.saving === 'idle' ? '' : t(`scorecard.${view.saving}`)}
              </output>
              {liveHref && !submitted && (
                // A button, not a link: the live page reads the draft, so it is saved first.
                <Button disabled={view.saving === 'saving' || leaveBlocked} onClick={() => view.onSaveAndGo(liveHref)}>
                  {t('scorecard.startLive')}
                </Button>
              )}
              <Button disabled={view.saving === 'saving' || leaveBlocked} onClick={view.onSaveAndClose}>
                {t('scorecard.saveAndClose')}
              </Button>
            </div>
          )
        }
      />
      <div className="flex flex-col gap-6">
        {/* The assistant strip, for who may ask (AIV-P1-514): it names the tool and suggests nothing. */}
        {canAsk && (
          <Agent
            prompt={t('interviews.agent.ask')}
            suggestions={[]}
            onSelect={() => {}}
            actions={[t('mcp.titles.get_interview_links')]}
          />
        )}
        {/* The job or person the link named is not this interview's, so Interviews stands in (AIV-P1-710). */}
        {trail.fallback && <p className="text-meta text-text-2">{t('scorecard.originGone')}</p>}
        {!view.canEdit && (
          <p className="text-body text-text">
            {t(view.submitted ? 'scorecard.submittedReadOnly' : 'scorecard.readOnly')}
          </p>
        )}
        {/* SAFETY: whoever may not see the link learns only that one is saved (AIV-P1-197). */}
        {!view.meetingUrl && view.meetingTool && (
          <p className="text-meta text-text-2">
            {t('scorecard.linkSaved', { tool: t(`interviews.meetingTool.${view.meetingTool}`) })}
          </p>
        )}
        <Rounds view={view} submitted={submitted} />
        {view.guide && (
          <p className="text-body text-text-2">
            {view.guide.status === 'ready'
              ? t('scorecard.guide.generated', { round: view.round, gaps: view.guide.gaps })
              : t(view.guide.status === 'no_gaps' ? 'scorecard.guide.noGaps' : 'scorecard.guide.failed')}
          </p>
        )}
        <div className="grid items-start gap-5 min-[1100px]:grid-cols-[minmax(0,1.76fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-5">
            {/* The scale and the summary first; the recommendation and "Submit scorecard" after the competencies. */}
            <RatingScale />
            {children}
            {view.competencies
              .filter((c) => !c.other)
              .map((competency) => (
                <Competency key={competency.competencyId} competency={competency} view={view} findings={findings} />
              ))}
            {others.length > 0 && (
              <Card>
                <Accordion
                  title={t('scorecard.others')}
                  // Opened when one is rated or needs its note: a closed panel hides the field a refused submit focuses.
                  defaultOpen={others.some((c) =>
                    view.draft.competencies.some((d) => d.competencyId === c.competencyId && d.rating),
                  )}
                  {...(view.noNote.some((id) => others.some((c) => c.competencyId === id)) && { open: true })}
                >
                  <div className="flex flex-col gap-6 pt-3">
                    <p className="text-meta text-text-2">{t('scorecard.othersHint')}</p>
                    {others.map((competency) => (
                      <Competency
                        key={competency.competencyId}
                        competency={competency}
                        view={view}
                        findings={findings}
                      />
                    ))}
                  </div>
                </Accordion>
              </Card>
            )}
          </div>
          {/* The score and the recommendation stay in view beside a long list of competencies (AIV-P1-690). */}
          <div className="flex min-w-0 flex-col gap-5 min-[1100px]:sticky min-[1100px]:top-[calc(var(--sticky-offset)+1rem)] min-[1100px]:max-h-[calc(100dvh-var(--sticky-offset)-2rem)] min-[1100px]:overflow-y-auto min-[1100px]:px-1">
            {effect}
            <Card>
              <section aria-labelledby="recommendation-title" className="flex flex-col gap-3">
                <h2 id="recommendation-title" className="font-display text-section text-text">
                  {t('scorecard.recommendation')}
                </h2>
                <RadioGroup
                  legend={t('scorecard.recommendationGroup')}
                  options={RECOMMENDATIONS.map((value) => ({
                    value,
                    label: t(`scorecard.recommendations.${value}`, { round: view.round }),
                  }))}
                  value={view.draft.recommendation ?? ''}
                  onValueChange={(value) => view.onRecommend(value as Recommendation)}
                  disabled={!view.canEdit}
                />
                {view.canEdit && (
                  <>
                    {/* A person records the outcome; submitting is audited and moves no stage (AGENTS.md 1.5). */}
                    <p className="text-meta text-text-2">{t('scorecard.yourCall')}</p>
                    <div>
                      <Button
                        variant={quietSubmit || view.confirming ? 'secondary' : 'primary'}
                        // Stays enabled while the card is open: it is where Escape returns focus (WCAG 2.4.3).
                        id="submit-scorecard"
                        disabled={
                          view.saving === 'saving' ||
                          view.outcome === 'submitting' ||
                          submitted ||
                          view.previewBlock !== null
                        }
                        {...(view.previewBlock && { 'aria-describedby': 'submit-waits' })}
                        onClick={view.onSubmit}
                      >
                        {t('scorecard.submit')}
                      </Button>
                    </div>
                    {view.blocked && (
                      <p role="alert" className="text-body font-normal text-text">
                        {t('scorecard.rateOrMark')}
                      </p>
                    )}
                    {view.early && (
                      // Nothing is submitted until "Submit now": the interview has not happened yet (AIV-P1-487).
                      <div
                        role="alert"
                        className="flex flex-col gap-2.5 rounded-control border border-border-strong p-3"
                      >
                        <p className="text-body font-normal text-text">
                          {t('scorecard.early.ask', { at: new Date(view.early), zone: zoneLabel(timeZone) })}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="secondary" onClick={view.onNotYet}>
                            {t('scorecard.early.notYet')}
                          </Button>
                          <Button variant="ghost" onClick={view.onSubmitNow}>
                            {t('scorecard.early.submitNow')}
                          </Button>
                        </div>
                      </div>
                    )}
                    {view.unrated && (
                      // Nothing is submitted until "Submit anyway": an unrated competency stays a gap (AIV-P1-172).
                      <div
                        role="alert"
                        className="flex flex-col gap-2.5 rounded-control border border-border-strong p-3"
                      >
                        <p className="text-body font-normal text-text">{t('scorecard.unrated.ask', view.unrated)}</p>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="secondary" onClick={view.onRateThem}>
                            {t('scorecard.unrated.rateThem')}
                          </Button>
                          <Button variant="ghost" onClick={view.onSubmitAnyway}>
                            {t('scorecard.unrated.submitAnyway')}
                          </Button>
                        </div>
                      </div>
                    )}
                    {/* The preview of what this adds, in the shared dialog; only its Confirm sends anything (AGENTS.md 1.5, AIV-P1-387). */}
                    <PreviewConfirmCard
                      open={view.confirming}
                      onOpenChange={() => {}}
                      closeLabel={t('scorecard.confirm.close')}
                      title={t('scorecard.confirm.title')}
                      confirmLabel={t('scorecard.confirm.confirm')}
                      pendingLabel={t('scorecard.confirm.pending')}
                      cancelLabel={t('scorecard.confirm.cancel')}
                      errorMessage={t('scorecard.confirm.failed')}
                      consequence={t('scorecard.confirm.consequence')}
                      onConfirm={view.onConfirm}
                      onCancel={view.onCancelConfirm}
                      onCloseAutoFocus={(event) => {
                        // "Submit anyway" is gone by now, so focus goes back to Submit.
                        event.preventDefault();
                        document.getElementById('submit-scorecard')?.focus();
                      }}
                    >
                      <div className="flex flex-col gap-3">
                        <span className="font-bold">{t('scorecard.confirm.adds')}</span>
                        {confirmBody}
                      </div>
                    </PreviewConfirmCard>
                    {view.previewBlock && (
                      <p id="submit-waits" className="text-meta text-text">
                        {t(`scorecard.waits.${view.previewBlock}`)}
                      </p>
                    )}
                  </>
                )}
                {/* Both stay mounted, outside the editable state the submit ends, so a result is announced. */}
                <output className="text-body font-normal text-text">
                  {view.outcome && !done && t(`scorecard.outcome.${view.outcome}`, { name, count: view.noNote.length })}
                </output>
                {view.outcome === 'incomplete' && view.noNote.length > 0 && <ErrorSummary view={view} />}
                <SuccessBanner>
                  {done && view.outcome && (
                    <>
                      {t(`scorecard.outcome.${view.outcome}`, { name })} {ranking}
                    </>
                  )}
                </SuccessBanner>
                {view.submitted && !done && <div className="text-body">{ranking}</div>}
              </section>
            </Card>
            {audit}
          </div>
        </div>
      </div>
    </>
  );
}

type Ready = Extract<ScorecardView, { status: 'ready' }>;

/**
 * What each answer does, defined once for every competency (AIV-P1-387; was four lines under each, AIV-P1-288). The
 * effects are the assessment's rule (RATING_TARGET). Strongly shown reads as Medium: one interviewer's word is never a
 * second source (AGENTS.md 1.6).
 */
export function RatingScale() {
  const t = useTranslations();
  const line = (label: string, effect: string) => (
    <div key={label}>
      <dt className="font-bold text-text">{t('scorecard.ratingLabel', { rating: label })}</dt>
      <dd>{effect}</dd>
    </div>
  );
  return (
    <Card>
      <section aria-labelledby="rating-scale-title" className="flex flex-col gap-2.5">
        <h2 id="rating-scale-title" className="font-display text-section text-text">
          {t('scorecard.scale.title')}
        </h2>
        <div id="rating-scale" className="flex max-w-[72ch] flex-col gap-1 text-meta text-text-2">
          <p className="font-bold text-text">{t('scorecard.scale.ratings')}</p>
          <dl className="flex flex-col gap-1">
            {RATINGS.toReversed().map((r) => line(t(`scorecard.ratings.${r}`), t(`scorecard.ratingEffects.${r}`)))}
          </dl>
          <p className="mt-1.5 font-bold text-text">{t('scorecard.scale.marks')}</p>
          <dl className="flex flex-col gap-1">
            {MARKS.map((m) => line(t(`scorecard.marks.${m}`), t(`scorecard.markEffects.${m}`)))}
          </dl>
        </div>
      </section>
    </Card>
  );
}

function Rounds({ view, submitted }: { view: Ready; submitted: boolean }) {
  const t = useTranslations();
  const step = 'flex flex-[1_1_200px] items-center gap-2.5 rounded-control border px-3.5 py-2.5';
  const dot = 'grid size-6 flex-none place-items-center rounded-full';
  const current = view.round - 1;
  // A plan never drops a round with interviews, but one planned before plans existed may sit past a shorter plan.
  const plan = view.plan.length >= view.round ? view.plan : [...view.plan, view.roundName];
  return (
    <ol aria-label={t('scorecard.rounds')} className="flex flex-wrap gap-3">
      <li className={`${step} border-border bg-surface`}>
        <span className={`${dot} ${view.assessed ? 'bg-action text-on-action' : 'border border-border-strong'}`}>
          {view.assessed && tick}
        </span>
        <span className="flex flex-col">
          <span className="font-bold text-text">{t('scorecard.assessed')}</span>
          <span className="flex flex-wrap items-center gap-2 text-meta text-text-2">
            {view.assessed
              ? t('scorecard.assessedOn', {
                  at: new Date(view.assessed.at),
                  // One notation (AIV-P1-328): "68 of 100 backed by evidence · up to 84 if claims hold".
                  score: formatScore(t, scoreOf(view.assessed)).caption,
                })
              : t('scorecard.notAssessedYet')}
            {view.assessed ? (
              <ValueBasis basis="observed" label={t('ranking.observed')} />
            ) : (
              <ValueBasis basis="not-available" label={t('ranking.notYetAvailable')} />
            )}
          </span>
        </span>
      </li>
      {plan.map((name, i) => {
        // This interview's round, once its scorecard is in, is done for this candidate (AIV-P1-279).
        const done = i === current && submitted;
        return (
          <li
            key={i}
            aria-current={i === current ? 'step' : undefined}
            className={`${step} ${i === current ? 'border-action bg-surface-subtle' : 'border-border bg-surface'}`}
          >
            <span className={`${dot} ${done ? 'bg-action text-on-action' : 'border border-border-strong'}`}>
              {done && tick}
            </span>
            <span className="flex flex-col">
              <span className="font-bold text-text">{name ?? t('interviews.roundNumber', { n: i + 1 })}</span>
              <span className="text-meta text-text-2">
                {t(
                  done
                    ? 'scorecard.roundDone'
                    : i === current
                      ? 'scorecard.current'
                      : i < current
                        ? 'scorecard.earlier'
                        : 'scorecard.later',
                )}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Moves the focus to a field and brings it into view (AIV-P1-288); jsdom has no scrollIntoView. */
const focusNow = (element: HTMLElement | null) => {
  element?.focus();
  element?.scrollIntoView?.({ block: 'center' });
};

/**
 * A refused submit's fixes (AIV-P1-288): each rated competency with no note, as a button that takes the focus to its
 * note; and that the draft is saved, beside the error rather than instead of it.
 */
function ErrorSummary({ view }: { view: Ready }) {
  const t = useTranslations();
  const names = new Map(view.competencies.map((c) => [c.competencyId, c.name]));
  return (
    <Card tone="inset" contentClassName="flex flex-col gap-2">
      <ul aria-label={t('scorecard.toFix')} className="flex flex-col gap-2">
        {view.noNote.map((id) => (
          <li key={id}>
            <button
              type="button"
              className="inline-flex min-h-11 items-center text-start text-body text-text underline underline-offset-2"
              onClick={() => focusNow(document.getElementById(`note-${id}`))}
            >
              {t('scorecard.fixNote', { name: names.get(id) ?? '' })}
            </button>
          </li>
        ))}
      </ul>
      {view.saving === 'saved' && <p className="text-meta text-text-2">{t('scorecard.saved')}</p>}
    </Card>
  );
}

export function Competency({
  competency,
  view,
  findings = new Map(),
  withEvidence = true,
  withChip = true,
}: {
  competency: ScorecardCompetency;
  view: Ready;
  findings?: ReadonlyMap<string, readonly Finding[]>;
  /** The live page shows the evidence beside the question, as "Evidence so far" (AIV-P1-514). */
  withEvidence?: boolean;
  /** Off where the row above the card already shows the chip (the live page's other questions). */
  withChip?: boolean;
}) {
  const t = useTranslations();
  const { competencyId: id, name, evidence } = competency;
  const found = findings.get(id) ?? [];
  const draft = view.draft.competencies.find((c) => c.competencyId === id);
  if (!draft) return null;
  const untested = notAssessed(draft);
  const noNote = view.noNote.includes(id);
  return (
    <Card>
      <section aria-labelledby={`competency-${id}`} className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Focusable, so the live page can move the focus here when it changes question (AIV-P1-514). */}
          <h2 id={`competency-${id}`} tabIndex={-1} className="flex-[1_1_220px] font-display text-section text-text">
            {name}{' '}
            <span className="font-sans text-meta font-normal text-text-2 tabular-nums">
              {t('candidateProfile.weight', { weight: competency.weightPercent })}
            </span>
          </h2>
          {withChip && <CompetencyChip competency={competency} />}
          {evidence?.lead && <Standing {...evidence.lead} />}
        </div>
        {withEvidence && (
          <CompetencyEvidence competency={competency} findings={found} upTo={view.assessed?.upperBound ?? null} />
        )}
        {competency.description && (
          <p className="flex max-w-[72ch] flex-col gap-0.5 text-body text-text">
            <span className="text-meta font-bold">{t('scorecard.guide.forCandidate')}</span>
            {competency.description}
          </p>
        )}
        <div className="flex flex-col gap-1.5">
          <span className="text-meta font-bold text-text">{t('scorecard.questions')}</span>
          {competency.questions.length === 0 && (
            <p className="text-meta text-text-2">
              {t('scorecard.noQuestions')}{' '}
              {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
              <Link href={view.profileHref as Route} className="underline underline-offset-2 hover:text-text">
                {t('scorecard.suggestOnProfile')}
              </Link>
            </p>
          )}
          <ol
            className={`flex max-w-[72ch] flex-col gap-3 text-body text-text ${competency.questions.length > 0 ? 'list-decimal ps-4.5' : ''}`}
          >
            {draft.questions.map((question, i) => {
              const suggested = competency.questions[i];
              return (
                // The model may repeat a question, and questions are never reordered.
                <li key={`${i}:${question.text}`} className="flex flex-col gap-1">
                  {question.text && <span className="text-card">{question.text}</span>}
                  {suggested && (
                    <>
                      <span className="text-meta text-text-2">
                        <strong className="font-bold text-text">{t('suggestedQuestions.strong')}</strong>{' '}
                        {suggested.strongAnswer}
                      </span>
                      <span className="text-meta text-text-2">
                        <strong className="font-bold text-text">{t('suggestedQuestions.weak')}</strong>{' '}
                        {suggested.weakAnswer}
                      </span>
                    </>
                  )}
                  <SegmentedControl
                    // The legend is the visible label of the interviewer's own questions, and read only for the rest.
                    legend={question.text ? t('scorecard.question', { number: i + 1 }) : t('scorecard.ownQuestions')}
                    {...(question.text && { className: '[&>legend]:sr-only' })}
                    options={MARKS.map((mark) => ({ value: mark, label: t(`scorecard.marks.${mark}`) }))}
                    value={question.mark ?? ''}
                    onValueChange={(value) => view.onMark(id, i, value as Mark)}
                    disabled={!view.canEdit}
                  />
                  {/* A radio cannot be unchecked: the way back to "no mark" (the controller clears on the same mark). */}
                  {view.canEdit && question.mark !== null && (
                    <Button
                      variant="ghost"
                      className="self-start"
                      aria-label={t('scorecard.clearMarkFor', {
                        question: question.text
                          ? t('scorecard.question', { number: i + 1 })
                          : t('scorecard.ownQuestions'),
                      })}
                      onClick={() => question.mark && view.onMark(id, i, question.mark)}
                    >
                      {t('scorecard.clearMark')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
        {/* A ready guide's live task (AIV-P2-003); the Live task panel above reveals it to the candidate (AIV-P2-055). */}
        {view.guide?.status === 'ready' &&
          (competency.liveTask ? (
            <div className="flex max-w-[72ch] flex-col gap-1 text-body text-text">
              <span className="text-meta font-bold">{t('scorecard.guide.liveTask')}</span>
              <span>{competency.liveTask.scenario}</span>
              <span className="text-meta text-text-2">
                {t('scorecard.guide.taskMeta', {
                  minutes: competency.liveTask.minutes,
                  policy: t(`scorecard.guide.aiPolicy.${competency.liveTask.aiPolicy}`),
                })}
              </span>
              <span className="text-meta text-text-2">
                <strong className="font-bold text-text">{t('scorecard.guide.probes')}</strong>{' '}
                {competency.liveTask.quotes.map((quote) => `“${quote}”`).join(' ')}
              </span>
            </div>
          ) : (
            <p className="text-meta text-text-2">{t('scorecard.guide.noLiveTask')}</p>
          ))}
        <div className="-mx-4 flex flex-col gap-2 border-t border-border px-4 pt-3.5">
          <SegmentedControl
            legend={
              <>
                {t('scorecard.assessment')}
                <span className="sr-only">{`: ${name}`}</span>
              </>
            }
            options={RATINGS.map((value) => ({ value, label: t(`scorecard.ratings.${value}`) }))}
            // SAFETY: a competency that was not tested shows no rating and takes none (AGENTS.md 1.6).
            value={untested ? '' : (draft.rating ?? '')}
            onValueChange={(value) => view.onRate(id, value as Rating)}
            disabled={untested || !view.canEdit}
            aria-describedby={untested ? `untested-${id} rating-scale` : 'rating-scale'}
          />
          {untested && (
            <p id={`untested-${id}`} className="text-body font-normal text-text">
              {t('scorecard.notAssessed')}
            </p>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`note-${id}`}>{t('scorecard.note')}</Label>
            <Textarea
              id={`note-${id}`}
              // A submit refused for this note moves the focus to it; the ref runs when it becomes this note's.
              ref={view.focusNote === id ? focusNow : undefined}
              aria-invalid={noNote}
              aria-describedby={noNote ? `no-note-${id} note-count-${id}` : `note-count-${id}`}
              rows={2}
              maxLength={NOTE_MAX}
              className="resize-y"
              placeholder={t('scorecard.notePlaceholder')}
              value={draft.note}
              disabled={!view.canEdit}
              onChange={(event) => view.onNote(id, event.target.value)}
            />
            <p id={`note-count-${id}`} className="text-meta text-text-2 tabular-nums">
              {t('scorecard.noteCount', { count: draft.note.length, max: NOTE_MAX })}
            </p>
            {noNote && (
              <p id={`no-note-${id}`} role="alert" className="text-body font-normal text-text">
                {/* Not shown lowers the evidence: its note says what was asked and what was missing (AIV-P1-274). */}
                {t(draft.rating === 'not_shown' ? 'scorecard.addNoteNotShown' : 'scorecard.addNote')}
              </p>
            )}
          </div>
        </div>
      </section>
    </Card>
  );
}

/**
 * What the latest assessment cites for a competency: its interview findings, each cited item's own words (only what the
 * proven level rests on highlighted), the limit and the sources. On the scorecard's card, and the live page's "Evidence
 * so far" (AIV-P1-514).
 */
/**
 * What the round tests, as a chip with its icon and word (AIV-P1-514): "Claim to test" for a competency that rests on
 * claims only, "Unassessed" for one with no evidence at all; nothing for one with evidence behind it.
 */
export function CompetencyChip({ competency: { evidence } }: { competency: Pick<ScorecardCompetency, 'evidence'> }) {
  const t = useTranslations();
  if (evidence?.claimOnly)
    return (
      <Chip tone="warn" icon={claimIcon}>
        {t('scorecard.claimToTest')}
      </Chip>
    );
  if (!evidence || evidence.items.length === 0) return <Chip icon={unassessedIcon}>{t('scorecard.unassessed')}</Chip>;
  return null;
}

export function CompetencyEvidence({
  competency: { evidence },
  findings: found = [],
  upTo = null,
}: {
  competency: ScorecardCompetency;
  findings?: readonly Finding[];
  upTo?: number | null;
}) {
  const t = useTranslations();
  return (
    <>
      {found.length > 0 && <FindingLines findings={found} claims={evidence?.claims ?? false} upTo={upTo} />}
      {!evidence || evidence.items.length === 0 ? (
        <p className="text-body text-text-2">{t('candidateProfile.noEvidence')}</p>
      ) : (
        <ul className="flex max-w-[72ch] flex-col gap-1.5 text-body text-text">
          {evidence.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {/* SAFETY: the highlighter marks only what the proven level rests on; a claim stays plain (AGENTS.md 1.6). */}
              <span>
                {item.highlighted ? (
                  <EvidenceHighlight
                    text={item.excerpt}
                    citations={[{ start: 0, end: item.excerpt.length, sourceId: item.id }]}
                    markLabel={t('candidateProfile.markLabel')}
                    source={item.source ?? ''}
                  />
                ) : (
                  item.excerpt
                )}
              </span>
              {/* SAFETY: an item weaker than the row's lead says so itself; it never reads under the lead's tag. */}
              {item.own && <Standing {...item.own} under={evidence.lead} />}
            </li>
          ))}
        </ul>
      )}
      {evidence && <LimitLine card={evidence} />}
      {evidence && evidence.sources.length > 0 && (
        <ul
          aria-label={t('candidateProfile.sources')}
          className="flex flex-wrap gap-x-4.5 gap-y-1.5 text-meta text-text-2"
        >
          {evidence.sources.map((chip) => (
            <li key={chip.key} className="inline-flex items-center gap-1.5">
              {linkIcon}
              <span>
                {chip.kind === 'check' ? (
                  t('candidateProfile.checked', { method: chip.method, at: chip.at })
                ) : chip.kind === 'text' ? (
                  chip.text
                ) : (
                  <a
                    // A file opens through the route that issues its 5-minute link and audits the access; the id is opaque.
                    href={chip.kind === 'link' ? chip.url : `/api/files/${chip.fileId}/link`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2 hover:text-text"
                  >
                    {chip.text}
                    <span className="sr-only"> {t('candidateProfile.newTab')}</span>
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
