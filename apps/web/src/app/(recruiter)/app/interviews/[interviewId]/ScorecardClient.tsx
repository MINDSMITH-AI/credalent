'use client';

import { useTranslations } from '@credalent/i18n/react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { useQuestionsController } from '@/features/evidence-profile';
import { withOrigin, type Trail } from '@/features/interviews/domain/origin.ts';
import { PlanNextOutcomeLine, PlanNextRound } from '@/features/interviews/components/PlanNextRound.tsx';
import { usePlanNextController } from '@/features/interviews/hooks/usePlanNextController.ts';
import { useStartController } from '@/features/interviews/hooks/useStartController.ts';
import { useAskAssistant } from '@/features/assistant';
import { ScoreHistory } from '@/features/evidence-profile/components/ScoreHistory.tsx';
import { findingsOf, type HistoryView } from '@/features/evidence-profile/domain/history.ts';
import type { SummaryPanel } from '@/features/interview-summary/domain/summary.ts';
import type { LiveTaskView } from '@/features/live-task/domain/liveTask.ts';
import { Scorecard } from '@/features/scorecard/components/Scorecard.tsx';
import { EffectLines, ScoreEffect } from '@/features/scorecard/components/ScoreEffect.tsx';
import type { ScorecardData, Tab } from '@/features/scorecard/domain/scorecard.ts';
import { useScoreEffectController } from '@/features/scorecard/hooks/useScoreEffectController.ts';
import { useScorecardLayout } from '@/features/scorecard/hooks/useScorecardLayout.ts';
import { useScorecardController } from '@/features/scorecard/hooks/useScorecardController.ts';
import { LiveTaskClient } from './LiveTaskClient.tsx';
import { MeetingSummaryClient } from './MeetingSummaryClient.tsx';

/**
 * The scorecard form with its draft (AIV-P2-004), the live preview of its ratings for whoever fills it in (AIV-P2-005),
 * which "Submit scorecard" applies (AIV-P2-006), and, for who may fill it in, the meeting-summary panel under the
 * competencies (AIV-P1-115), which fills this draft from a summary or transcript (AIV-P2-097), and above it, for the
 * same people, the live task panel (AIV-P2-055). While either panel's preview card is open, its button is the view's one
 * primary button.
 */
export function ScorecardClient({
  data,
  summary = null,
  history = null,
  liveTasks = null,
  liveAllowed = true,
  trail,
  from,
  tab,
  skills,
}: {
  data: ScorecardData;
  summary?: SummaryPanel | null;
  history?: HistoryView | null;
  /** The revealed live tasks, for who holds the scorecard; null for anyone else, who gets no panel. */
  liveTasks?: LiveTaskView[] | null;
  /** False when the plan has no live assistant (AIV-P5-043): no way to the live page from here. */
  liveAllowed?: boolean;
  /** Where the page was opened from, resolved on the server (AIV-P1-710), and its token for the live page. */
  trail?: Trail;
  from?: string;
  /** The tab to open on: "End interview and review" opens Review and submit (AIV-P1-784). */
  tab?: Tab;
  /** "Questions by skill", drawn in the guide (AIV-P1-564). */
  skills?: ReactNode;
}) {
  const t = useTranslations('scorecard');
  const [proposalsOpen, setProposalsOpen] = useState(summary?.summary?.status === 'proposed');
  const [taskPreviewOpen, setTaskPreviewOpen] = useState(false);
  // A fill still running would land after leaving: the live page could autosave its older copy over it.
  const [summaryBusy, setSummaryBusy] = useState(false);
  const scorecard = useScorecardController(data, trail?.back);
  const canAsk = useAskAssistant() !== null;
  const effect = useScoreEffectController(data, scorecard.draft);
  const starter = useStartController();
  const planNext = usePlanNextController();
  const router = useRouter();
  const questions = useQuestionsController(
    { candidateId: data.candidateId, jobId: data.jobId },
    { status: 'not_suggested' },
    () => router.refresh(),
  );
  const start = {
    pending: starter.pending,
    onStart: () => void scorecard.onSaveThen(() => starter.onStart(data.interviewId, from)),
  };
  const layout = useScorecardLayout({
    refused: scorecard.focusNote,
    liveTasks: liveTasks?.length ?? 0,
    ...(tab && { start: tab }),
  });
  const [first] = data.competencies;
  // Who holds the scorecard knows its ratings from the form; a recruiter, who never gets the draft, from the server's
  // ids of what the interviewer rated (AIV-P2-106).
  const rated = useMemo(
    () =>
      new Set(
        data.canEdit
          ? scorecard.draft.competencies.filter((c) => c.rating).map((c) => c.competencyId)
          : (summary?.summary?.rated ?? []),
      ),
    [data.canEdit, scorecard.draft, summary],
  );
  return (
    <Scorecard
      layout={layout}
      view={{
        status: 'ready',
        ...data,
        ...scorecard,
        // No preview, no submit: with ratings, it waits for their preview (AGENTS.md 1.5).
        previewBlock: effect.status === 'ready' || effect.status === 'empty' ? null : effect.status,
        // The preview shown is what the submit applies (AIV-P2-006): the assessment refuses any other.
        onSubmit: () => void scorecard.onSubmit(effect.status === 'ready' ? effect.previewId : null),
      }}
      skills={skills}
      quietSubmit={proposalsOpen || taskPreviewOpen}
      canAsk={canAsk}
      planNext={data.nextRound && <PlanNextRound offer={data.nextRound} view={planNext} variant="primary" />}
      // Questions come from the assessment's gaps, so there are none to suggest before it.
      suggest={
        data.canEdit && data.assessed
          ? {
              pending: questions.pending,
              says: questions.problem ?? (questions.view.status === 'no_gaps' ? 'no_gaps' : null),
              onSuggest: questions.onSuggest,
            }
          : undefined
      }
      planNextOutcome={<PlanNextOutcomeLine view={planNext} jobId={data.jobId} />}
      leaveBlocked={summaryBusy}
      findings={findingsOf(history)}
      {...(trail && { trail })}
      {...(data.video && liveAllowed && { liveHref: withOrigin(`/app/interviews/${data.interviewId}/live`, from) })}
      effect={data.canEdit && first && <ScoreEffect state={effect} first={first.name} start={start} />}
      confirmBody={
        effect.status === 'ready' ? (
          <EffectLines state={effect} live={false} />
        ) : (
          <p className="text-meta">{t('confirm.nothing')}</p>
        )
      }
      audit={
        history &&
        history.length > 0 && <ScoreHistory steps={history} title={t('auditTitle')} headingId="audit-trail" withActor />
      }
      proposed={
        effect.status === 'ready'
          ? // Both from the preview: a Not shown lowers the "up to" as well (AIV-P1-784).
            { backed: effect.backedScore.to, upTo: effect.upTo }
          : null
      }
      liveTask={liveTasks && <LiveTaskClient data={data} tasks={liveTasks} onPreviewOpen={setTaskPreviewOpen} />}
      // loadSummary is null for who may not act on the summary; a recruiter may, for the interviewer (AIV-P2-106).
      meeting={
        summary && (
          <MeetingSummaryClient
            data={summary}
            // A recruiter's fill lands in the interviewer's draft, which never reaches this read-only form.
            scorecard={{
              interviewerUserId: scorecard.interviewerUserId,
              rated,
              onFilled: data.canEdit ? scorecard.onFilled : () => {},
            }}
            onProposalsOpen={setProposalsOpen}
            onBusy={setSummaryBusy}
          />
        )
      }
    />
  );
}
