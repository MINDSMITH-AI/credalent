'use client';

import { useState } from 'react';
import { withOrigin, type Trail } from '@/features/interviews/domain/origin.ts';
import { useAskAssistant } from '@/features/assistant';
import type { LiveTaskView } from '@/features/live-task/domain/liveTask.ts';
import { LiveInterview } from '@/features/scorecard/components/LiveInterview.tsx';
import { ScoreEffect } from '@/features/scorecard/components/ScoreEffect.tsx';
import { sendState, type ScorecardData } from '@/features/scorecard/domain/scorecard.ts';
import { useScoreEffectController } from '@/features/scorecard/hooks/useScoreEffectController.ts';
import { useScorecardController } from '@/features/scorecard/hooks/useScorecardController.ts';
import { followTranscript } from '@/features/interview-summary/services/summaryActions.ts';
import { LiveTaskClient } from '../LiveTaskClient.tsx';

/**
 * The live page's form (AIV-P1-196): the scorecard's own draft, saved by itself; submitting stays on the scorecard.
 * "Score as you rate" is the scorecard's own preview (AIV-P2-005), which changes nothing (AIV-P1-514).
 */
export function LiveClient({
  data,
  liveTasks = null,
  trail,
  from,
}: {
  data: ScorecardData;
  /** The interview's live tasks, for who holds the scorecard (AIV-P2-102); null for anyone else: no section. */
  liveTasks?: LiveTaskView[] | null;
  trail?: Trail;
  from?: string;
}) {
  const scorecard = useScorecardController(data, trail?.back);
  const effect = useScoreEffectController(data, scorecard.draft);
  const [current, setCurrent] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  // Null for members who may not ask: no assistant strip then.
  const canAsk = useAskAssistant() !== null;
  const [first] = data.competencies;
  const scorecardHref = withOrigin(`/app/interviews/${data.interviewId}`, from);
  return (
    <LiveInterview
      view={{
        status: 'ready',
        ...data,
        ...scorecard,
        previewBlock: null,
        onSubmit: () => undefined,
        onSaveAndGo(href) {
          // "End interview and review" also has a Teams call's transcript follow (AIV-P2-100); should that fail, the page goes on.
          if (data.meetingTool === 'teams') void followTranscript(data.interviewId).catch(() => {});
          return scorecard.onSaveAndGo(href);
        },
      }}
      scorecardHref={scorecardHref}
      reviewHref={`${scorecardHref}${from ? '&' : '?'}tab=review`}
      {...(trail && { trail })}
      current={current}
      onCurrent={setCurrent}
      canAsk={canAsk}
      challenges={
        liveTasks && (
          <LiveTaskClient
            data={data}
            tasks={liveTasks}
            mode="send"
            sendTo={sendState(data.consent)}
            onPreviewOpen={setPreviewOpen}
          />
        )
      }
      quietEnd={previewOpen}
      effect={data.canEdit && first && <ScoreEffect state={effect} first={first.name} live />}
    />
  );
}
