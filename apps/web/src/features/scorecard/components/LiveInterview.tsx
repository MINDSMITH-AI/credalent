'use client';
// The live interview page (AIV-P1-196), ported to R-Live.dc.html (Credalent Blue, AIV-P1-514): "Live interview" with
// "The call runs in your meeting software…" and "Open meeting"; the assistant strip; the ink panel with the round, the
// person, "Question 1 of 2 · <competency>" and "End interview and review"; the current question's card; the other
// questions as rows; and beside them "Score as you rate", "Evidence so far", the coverage and the rating scale.
// Deviations, each for a later ticket, a rule or the data:
// - no "18 min left" ring: the interview stores no start time or length, and a clock from opening the page would state
//   a time nobody recorded (AGENTS.md 1.7);
// - no "Follow-up idea" note: the page makes no AI call and the assistant does not read the call;
// - "Open meeting" opens the saved link in Teams, Google Meet or Zoom in a new window, or a line says there is none (or,
//   to a viewer who may not read it, only which tool is saved, AIV-P1-197): the call never runs inside the page
//   (ADR-019);
// - the current question's card is the scorecard's own (questions with "Not asked", "Not answered" and "Asked and
//   answered", rating, note), its evidence moved beside it as "Evidence so far"; each other question is a row that opens
//   its card, and "Ask this now" makes it the current one: the draft records why a question tested nothing;
// - "Score as you rate" is the scorecard's preview (before, now), for who may fill it in; "End interview and review" is
//   primary, the view's one: submitting stays on the scorecard;
// - the coverage card counts competencies rated and questions marked, in words, without the earlier bar;
// - the assistant strip names `get_interview_links`, suggests nothing, and shows only to who may ask;
// - the candidate's consent shows as three badges under the header (AIV-P1-200), with the wording they answered;
// - AIV-P2-102: "Live challenges" is the live task panel (AIV-P2-055) at the end of the left column, not the artboard's
//   three tiles: its preview card shows exactly what the candidate will see and "Send to candidate" is its one primary
//   button (while it is open "End interview and review" steps back to a default button), so a task is chosen from the
//   guide or the library rather than from fixed tiles; the artboard's "Explain your own code" and "Make a flaky test
//   stable" tiles are later tickets (AIV-P2-103, AIV-P2-104), and "Show your prompting" is any task whose AI use is
//   allowed (AIV-P2-056);
// - an interviewer with no grant gets the scorecard's 404 (the [interviewId] layout's `seesInterview`), not a 403: the
//   page must not say the interview exists.

import { useTranslations } from '@credalent/i18n/react';
import { Accordion, Agent, Breadcrumb, Button, buttonClassName, Card, Note, PageHeader, Panel } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useRef, type ReactNode } from 'react';
import { ConsentLines, ConsentWording } from '@/features/interview-consent';
import { PLAIN_TRAIL, type Trail } from '@/features/interviews/domain/origin.ts';
import { liveCoverage, othersOf } from '../domain/scorecard.ts';
import { trailItems } from './trailItems.tsx';
import { Competency } from './Competency.tsx';
import { CompetencyChip, CompetencyEvidence } from './CompetencyEvidence.tsx';
import { RatingScale } from './RatingScale.tsx';
import type { ScorecardView } from './Scorecard.tsx';

type Ready = Extract<ScorecardView, { status: 'ready' }>;

export function LiveInterview({
  view,
  scorecardHref,
  reviewHref,
  trail = PLAIN_TRAIL,
  current,
  onCurrent,
  effect,
  canAsk = false,
  challenges,
  quietEnd = false,
  meetingLink,
}: {
  view: Ready;
  /** The member may ask Credalent: the assistant strip shows (AIV-P1-514). */
  canAsk?: boolean;
  scorecardHref: string;
  /** "End interview and review": the scorecard on its Review and submit tab (AIV-P1-784). */
  reviewHref: string;
  /** Where the page was opened from (AIV-P1-710). */
  trail?: Trail;
  /** The question being asked: an index into the round's own competencies. */
  current: number;
  onCurrent: (index: number) => void;
  /** "Score as you rate", for who may fill the scorecard in. */
  effect?: ReactNode;
  /** "Live challenges" (AIV-P2-102), for who holds the scorecard. */
  challenges?: ReactNode;
  /** "Add meeting link" where there is none, for who may set it (AIV-P1-784). */
  meetingLink?: ReactNode;
  /** A challenge's preview card is open: its button is the view's one primary, so "End interview and review" steps back. */
  quietEnd?: boolean;
}) {
  const t = useTranslations();
  const name = view.candidate ?? t('interviews.unnamed');
  const round = view.roundName ?? t('interviews.roundNumber', { n: view.round });
  // The round's own competencies; the others are rated on the scorecard if at all (AIV-P1-473).
  const own = view.competencies.filter((c) => !c.other);
  const coverage = liveCoverage(view.draft, othersOf(view.competencies));
  const shown = own[current] ?? own[0];
  const at = shown ? own.indexOf(shown) : -1;
  // "Ask this now" leaves with its row, so the focus goes to the new question's heading (WCAG 2.4.3).
  const moved = useRef(false);
  const shownId = shown?.competencyId;
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    document.getElementById(`competency-${shownId}`)?.focus();
  }, [shownId]);
  // scorecardHref builds the path from an opaque id, which typed routes cannot check.
  const scorecard = scorecardHref as Route;
  const end = view.canEdit ? (
    // A button, not a link: the scorecard reads the draft, so the last change is saved first.
    <Button
      variant={quietEnd ? 'secondary' : 'primary'}
      disabled={view.saving === 'saving'}
      onClick={() => view.onSaveAndGo(reviewHref)}
    >
      {t('scorecard.live.end')}
    </Button>
  ) : (
    <Link href={reviewHref as Route} className={buttonClassName('primary')}>
      {t('scorecard.live.end')}
    </Link>
  );
  const tool = view.meetingTool && t(`interviews.meetingTool.${view.meetingTool}`);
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
              <Link key="scorecard" href={scorecard}>
                {t('scorecard.crumb', { round })}
              </Link>,
              t('scorecard.live.crumb'),
            ]}
          />
        }
        title={t('scorecard.live.pageTitle')}
        description={t('scorecard.live.lead')}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {/* Stays mounted so the change of its text is announced. */}
            <output className="text-meta text-text-2">
              {view.saving === 'idle' ? '' : t(`scorecard.${view.saving}`)}
            </output>
            {view.meetingUrl && tool && (
              // The call runs in the customer's own meeting software, in its own window (ADR-019).
              <a
                href={view.meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClassName('secondary')}
              >
                {t('scorecard.live.openMeeting')}
                <span className="sr-only"> {t('scorecard.live.openIn', { tool })}</span>
              </a>
            )}
          </div>
        }
      />
      <div className="flex flex-col gap-6">
        <Note>
          {view.meetingUrl && tool
            ? t('scorecard.live.ownWindow')
            : tool
              ? // The server withholds the link from this viewer (AIV-P1-197); only the tool's name is shown.
                t('scorecard.linkSaved', { tool })
              : t('scorecard.live.callEmpty')}{' '}
          {t('scorecard.live.callPrivacy')}
        </Note>
        {meetingLink}
        {canAsk && (
          <Agent
            prompt={t('interviews.agent.ask')}
            suggestions={[]}
            onSelect={() => {}}
            actions={[t('mcp.titles.get_interview_links')]}
          />
        )}
        <div className="flex flex-col gap-1">
          {view.consent !== undefined && <ConsentLines consent={view.consent} scheduledAt={view.scheduledAt} />}
          {view.consent && <ConsentWording version={view.consent.wordingVersion} />}
        </div>
        {!view.canEdit && (
          <p className="text-body text-text">
            {t(view.submitted ? 'scorecard.submittedReadOnly' : 'scorecard.readOnly')}
          </p>
        )}
        <div className="grid items-start gap-5 min-[1100px]:grid-cols-[minmax(0,1.76fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-5">
            {/* The shared Panel's headline is the 34 px page title; here it is the section's own heading (AIV-P1-694). */}
            <Panel section eyebrow={t('scorecard.live.eyebrow', { round })} title={name} action={end}>
              {shown && t('scorecard.live.question', { n: at + 1, of: own.length, name: shown.name })}
            </Panel>
            {shown && <Competency competency={shown} view={view} withEvidence={false} withScale={false} />}
            {own.length > 1 && (
              <Card flush as="section" aria-label={t('scorecard.live.others')}>
                {own.map((competency, i) =>
                  competency === shown ? null : (
                    <Accordion
                      key={competency.competencyId}
                      className="first:border-t-0"
                      toggleLabel={t('scorecard.live.show', { name: competency.name })}
                      title={i === at + 1 ? t('scorecard.live.next', { name: competency.name }) : competency.name}
                      action={
                        <>
                          <CompetencyChip competency={competency} />
                          <Button
                            size="compact"
                            aria-label={t('scorecard.live.askNowFor', { name: competency.name })}
                            onClick={() => {
                              // This button goes with its row: the focus moves to the new current question.
                              moved.current = true;
                              onCurrent(i);
                            }}
                          >
                            {t('scorecard.live.askNow')}
                          </Button>
                        </>
                      }
                    >
                      <Competency
                        competency={competency}
                        view={view}
                        withEvidence={false}
                        withChip={false}
                        withScale={false}
                      />
                    </Accordion>
                  ),
                )}
              </Card>
            )}
            {challenges}
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            {effect}
            {shown && (
              <Card as="section" aria-labelledby="evidence-so-far" contentClassName="flex flex-col gap-3">
                <h2 id="evidence-so-far" className="font-display text-section">
                  {t('scorecard.live.evidence')}
                </h2>
                <CompetencyEvidence competency={shown} />
              </Card>
            )}
            <Card as="section" aria-labelledby="coverage-title" contentClassName="flex flex-col gap-1">
              <h2 id="coverage-title" className="font-display text-section">
                {t('scorecard.live.coverageTitle')}
              </h2>
              <p className="font-bold text-text tabular-nums">
                {t('scorecard.live.coverage', { covered: coverage.rated, of: coverage.competencies })}
              </p>
              <p className="text-meta text-text-2 tabular-nums">
                {t('scorecard.live.questionsMarked', { marked: coverage.marked, of: coverage.questions })}
              </p>
            </Card>
            <RatingScale />
          </div>
        </div>
      </div>
    </>
  );
}
