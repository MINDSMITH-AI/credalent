'use client';

import { useEffect } from 'react';
import { LiveTaskPanel } from '@/features/live-task/components/LiveTaskPanel.tsx';
import type { LiveTaskPanelData, LiveTaskView } from '@/features/live-task/domain/liveTask.ts';
import { useLiveTaskController } from '@/features/live-task/hooks/useLiveTaskController.ts';
import type { ScorecardData } from '@/features/scorecard/domain/scorecard.ts';

/**
 * The live task panel on the scorecard (AIV-P2-055), for who holds the scorecard: the guide's tasks come from the page's
 * competencies, each titled with its competency until the interviewer names it in the preview. Says when its preview
 * card is open, so "Submit scorecard" steps back and the card's button is the view's one primary button.
 */
export function LiveTaskClient({
  data,
  tasks,
  mode = 'link',
  sendTo = { tasks: 'unanswered', longer: false },
  onPreviewOpen,
}: {
  data: ScorecardData;
  tasks: LiveTaskView[];
  /** `send` on the live page (AIV-P2-102): a task goes to the candidate's interview page; `link`: a link to paste. */
  mode?: 'link' | 'send';
  /** What the live page may do for this candidate (`sendState`). */
  sendTo?: LiveTaskPanelData['sendTo'];
  onPreviewOpen: (open: boolean) => void;
}) {
  const model = useLiveTaskController({
    interviewId: data.interviewId,
    canReveal: data.canEdit,
    mode,
    sendTo,
    competencies: data.competencies.map(({ competencyId, name, liveTask, other }) => ({
      competencyId,
      name,
      other,
      guideTask: liveTask && {
        title: name,
        scenario: liveTask.scenario,
        aiPolicy: liveTask.aiPolicy,
        minutes: liveTask.minutes,
      },
    })),
    tasks,
  });
  const open = model.preview !== null;
  useEffect(() => onPreviewOpen(open), [open, onPreviewOpen]);
  return <LiveTaskPanel model={model} />;
}
