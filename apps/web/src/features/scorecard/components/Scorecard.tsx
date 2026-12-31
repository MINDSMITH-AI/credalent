'use client';
// AIV-P1-714, AIV-P1-715, AIV-P1-716: RX-Scorecard.dc.html (the redesign proposal beside R-Scorecard). A compact header
// (candidate, job link, round, time and zone, interviewer, status, save status, "Save and close", the video button for
// video rounds), the rounds as one quiet line, and tabs: Interview guide, Meeting notes, Review and submit. On a wide
// screen the guide is three zones (the competency list, the current competency, a sticky summary); under 1100 px it is
// one column with tabs Interview guide, My questions, Notes and Review, and a competency dropdown. Deviations:
// - the "Job not available to you" state (the scorecard stays open under a warning) is not drawn: someone who lost the
//   job may not see its candidate (AGENTS.md 1.3), so the page closes to Interviews, which says so (AIV-P1-710);
// - the artboard's question model (Credalent suggested vs Interviewer question, follow-up, "Ask my own question", the
//   "Add your question" dialog, the library) is a proposal and not built here (AIV-P1-719, owner decision); questions
//   are the guide's, each with its strong and weak answer in one fold;
// - the rating stays per competency, with the note under it ("Observations" in the artboard), not per question;
// - the summary's "View score impact" opens "Review and submit", where the one live preview is drawn; no number shows
//   while interviewing (AGENTS.md 1.5), and the review shows the current and the proposed backed score;
// - the live task is "+ Add live task" in the summary and opens the existing panel below the competency; the
//   transcript and meeting summary are the Meeting notes tab; the audit trail is a fold in the summary;
// - "My questions" on a narrow screen holds the questions, rating and note; "Interview guide" the evidence and the
//   competency; the artboard's per-question own-question list waits for AIV-P1-719;
// - the artboard's 2,000 and 20,000 character limits and the 30-day retention are illustrative; the product's own
//   limits (the note's 1,000, the summary panel's) apply, and the wording of the privacy text is the panel's;
// - copy follows the product's plain words ("Not shown", "Clearly shown") where the artboard abbreviates.
// Earlier ports below (R-Scorecard, Interview artboards) still hold for the rules they record; their layout
// (round cards, the scale card, two columns, the slots `children`, `effect`) is replaced by the above.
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
//   task for this competency", and "Round 1 guide generated with questions for 2 competencies." above the cards,
//   not in the "Audit trail" card, which reads score changes only (the entry is in the audit log). This page asks for no questions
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
//   the ratings is on its way or unavailable, or the interview is not marked as started (AIV-P1-774), a line under the
//   button says why it waits (no preview, no submit,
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
  saving: 'idle' | 'saving' | 'saved' | 'failed' | 'newInterviewer';
  /** "Submit scorecard" was chosen with nothing rated or marked as not tested. */
  blocked: boolean;
  noNote: string[];
  focusNote: string | null;
  outcome: SubmitOutcome | 'submitting' | null;
  /** Why submitting waits: the ratings' preview is on its way or unavailable, or the interview is not marked as started; else null. */
  previewBlock: 'pending' | 'unavailable' | 'notHeld' | null;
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
  /**
   * What is still open while "Submit anyway?" waits for the person: competencies not rated (AIV-P1-172), no
   * recommendation chosen (AIV-P1-784), or both; null otherwise.
   */
  unrated: { count: number; of: number; noRecommendation: boolean } | null;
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

import { useTranslations } from '@credalent/i18n/react';
import { type Mark, type Rating, type Recommendation, type ScorecardDraft } from '@credalent/interviews';
import { Agent, Button, FilterTabs } from '@credalent/ui';
import type { ReactNode } from 'react';
import { PLAIN_TRAIL as PLAIN, type Trail } from '@/features/interviews/domain/origin.ts';
import type { Finding } from '@/features/evidence-profile';
import type { ScoreFigures } from '@/features/ranking/domain/score.ts';
import {
  liveCoverage,
  othersOf,
  type Layout,
  type ScorecardData,
  type SubmitOutcome,
  type Tab,
} from '../domain/scorecard.ts';
import { Competency } from './Competency.tsx';
import { CompetencyList } from './CompetencyList.tsx';
import { ReviewStage } from './ReviewStage.tsx';
import { ScorecardHeader } from './ScorecardHeader.tsx';
import { SummaryZone } from './SummaryZone.tsx';

export type Ready = Extract<ScorecardView, { status: 'ready' }>;

/** The outcomes after which the scorecard is submitted. */
const DONE: readonly (SubmitOutcome | 'submitting')[] = ['updated', 'unchanged', 'already'];

export function Scorecard({
  view,
  layout,
  meeting,
  skills,
  liveTask,
  effect,
  proposed = null,
  audit,
  confirmBody,
  quietSubmit = false,
  liveHref,
  trail = PLAIN,
  leaveBlocked = false,
  findings = new Map(),
  canAsk = false,
  planNext,
  planNextOutcome,
  suggest,
}: {
  view: Ready;
  /** The tab and competency shown (`useScorecardLayout`). */
  layout: Layout;
  /** "Plan Round 2" on the submitted scorecard (AIV-P1-784). */
  planNext?: ReactNode;
  planNextOutcome?: ReactNode;
  /** "Suggest questions" where there is no guide yet (AIV-P1-784), for who fills the scorecard in. */
  suggest?: { pending: boolean; says: 'waiting' | 'failed' | 'no_gaps' | null; onSuggest: () => void } | undefined;
  /** The member may ask Credalent (useAskAssistant is not null): the assistant strip shows. */
  canAsk?: boolean;
  /** Each competency's Not shown findings from the score history (AIV-P1-473). */
  findings?: ReadonlyMap<string, readonly Finding[]>;
  /** The Meeting notes tab: the meeting-summary panel (AIV-P1-115); absent for a member who may not act on it. */
  meeting?: ReactNode;
  /** "Questions by skill" (AIV-P1-564), in the guide under the ratings only (AIV-P1-787). */
  skills?: ReactNode;
  /** The live task panel, opened by "+ Add live task" (AIV-P1-715), or at once when tasks exist (`layout.taskOpen`). */
  liveTask?: ReactNode;
  /** "Score if you submit now" (AIV-P2-005), drawn in the review stage. */
  effect?: ReactNode;
  /** The backed score the ready preview gives; null until there is one. */
  proposed?: ScoreFigures | null;
  /** What the submit's preview card shows: the evidence the ratings add. */
  confirmBody?: ReactNode;
  /** "Audit history" (AIV-P1-046), a fold in the summary. */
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
  const { narrow, tab, setTab, currentId, setCurrentId, taskOpen, openTask, openNote, openUpload } = layout;
  const ready = view;
  const competencies = ready.competencies;
  const current = competencies.find((c) => c.competencyId === currentId) ?? competencies[0];
  // Just submitted here (announced); `view.submitted` alone is a scorecard reopened after its submit.
  const done = ready.outcome !== null && DONE.includes(ready.outcome);
  const submitted = ready.submitted || done;
  const index = current ? competencies.indexOf(current) : -1;
  const wideTab: Tab = tab === 'questions' ? 'guide' : tab;
  // The round's own competencies, as the summary, the review and the live page count them (AIV-P1-784).
  const cover = liveCoverage(ready.draft, othersOf(competencies));
  const group = competencies.filter((c) => c.other === current?.other);
  const tabs = narrow
    ? [
        { value: 'guide', label: t('scorecard.tabs.guide') },
        { value: 'questions', label: t('scorecard.tabs.questions') },
        { value: 'notes', label: t('scorecard.tabs.notesShort') },
        { value: 'review', label: t('scorecard.tabs.reviewShort') },
      ]
    : [
        { value: 'guide', label: t('scorecard.tabs.guide'), count: `${cover.rated}/${cover.competencies}` },
        { value: 'notes', label: t('scorecard.tabs.notes') },
        { value: 'review', label: t('scorecard.tabs.review') },
      ];
  const showGuide = tab === 'guide' || tab === 'questions';
  // Narrow: "Interview guide" is the competency and its evidence, "My questions" its questions, rating and note.
  const part = (which: 'guide' | 'questions') => (narrow && tab !== which ? 'hidden' : '');
  return (
    <>
      <ScorecardHeader
        view={ready}
        trail={trail}
        submitted={submitted}
        liveHref={liveHref}
        leaveBlocked={leaveBlocked}
      />
      <div className="flex flex-col gap-5">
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
        {!ready.canEdit && (
          <p className="text-body text-text">
            {t(ready.submitted ? 'scorecard.submittedReadOnly' : 'scorecard.readOnly')}
          </p>
        )}
        {/* SAFETY: whoever may not see the link learns only that one is saved (AIV-P1-197). */}
        {!ready.meetingUrl && ready.meetingTool && (
          <p className="text-meta text-text-2">
            {t('scorecard.linkSaved', { tool: t(`interviews.meetingTool.${ready.meetingTool}`) })}
          </p>
        )}
        <FilterTabs
          label={t('scorecard.tabs.label')}
          tabs={tabs}
          value={narrow ? tab : wideTab}
          onValueChange={(value) => setTab(value as Tab)}
        />
        <div hidden={!showGuide} className="flex flex-col gap-4">
          {ready.guide && (
            <p className="text-body text-text-2">
              {ready.guide.status === 'ready'
                ? t('scorecard.guide.generated', { round: ready.round, gaps: ready.guide.gaps })
                : t(ready.guide.status === 'no_gaps' ? 'scorecard.guide.noGaps' : 'scorecard.guide.failed')}
            </p>
          )}
          {/* With questions suggested there is something to ask, guide or not. */}
          {!ready.guide && competencies.every((c) => c.questions.length === 0) && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-body text-text-2">{t('scorecard.guide.none')}</p>
              {suggest && (
                <Button size="compact" disabled={suggest.pending} onClick={suggest.onSuggest}>
                  {t(suggest.pending ? 'scorecard.guide.suggesting' : 'scorecard.guide.suggest')}
                </Button>
              )}
              {/* Mounted empty, so what it says is announced. */}
              <output className="text-body text-text empty:hidden">
                {suggest?.says && t(`scorecard.guide.said.${suggest.says}`)}
              </output>
            </div>
          )}
          {/* One column must not grow to the longest competency name (AIV-P1-787). */}
          <div className="grid grid-cols-1 items-start gap-5 min-[1100px]:grid-cols-[250px_minmax(0,1fr)_300px]">
            <div>
              {current && (
                <CompetencyList
                  competencies={competencies}
                  draft={ready.draft}
                  currentId={current.competencyId}
                  narrow={narrow}
                  onSelect={setCurrentId}
                />
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              {current && (
                <Competency
                  key={current.competencyId}
                  competency={current}
                  view={ready}
                  findings={findings}
                  hide={narrow ? (tab === 'questions' ? 'evidence' : 'questions') : null}
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant="secondary"
                  disabled={index <= 0}
                  onClick={() => setCurrentId(competencies[index - 1]?.competencyId ?? '')}
                >
                  {t('scorecard.nav.previous')}
                </Button>
                <span className="text-meta text-text-2">
                  {current &&
                    t(current.other ? 'scorecard.nav.positionOther' : 'scorecard.nav.position', {
                      n: group.indexOf(current) + 1,
                      of: group.length,
                    })}
                </span>
                <Button
                  variant="secondary"
                  disabled={index < 0 || index >= competencies.length - 1}
                  onClick={() => setCurrentId(competencies[index + 1]?.competencyId ?? '')}
                >
                  {t('scorecard.nav.next')}
                </Button>
              </div>
              {taskOpen && liveTask}
              {skills && <div className={part('questions')}>{skills}</div>}
            </div>
            <div className={`${part('guide')} min-[1100px]:sticky min-[1100px]:top-[calc(var(--sticky-offset)+1rem)]`}>
              <SummaryZone
                view={ready}
                audit={audit}
                tools={{
                  addLiveTask: liveTask && !taskOpen ? openTask : null,
                  transcript: meeting ? openUpload : null,
                }}
                onViewScore={() => setTab('review')}
                onReview={() => setTab('review')}
              />
            </div>
          </div>
        </div>
        {/* Mounted while hidden, so the draft, the previews and the panels keep their state between tabs. */}
        <div hidden={tab !== 'notes'}>
          {meeting ?? <p className="text-body text-text-2">{t('scorecard.notes.none')}</p>}
        </div>
        <div hidden={tab !== 'review'}>
          <ReviewStage
            view={ready}
            trail={trail}
            submitted={submitted}
            done={done}
            proposed={proposed}
            effect={effect}
            confirmBody={confirmBody}
            quietSubmit={quietSubmit}
            onEdit={openNote}
            planNext={planNext}
            planNextOutcome={planNextOutcome}
          />
        </div>
      </div>
    </>
  );
}
