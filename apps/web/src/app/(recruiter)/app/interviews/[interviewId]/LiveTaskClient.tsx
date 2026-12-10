'use client';

import { useEffect } from 'react';
import { LiveTaskPanel } from '@/features/live-task/components/LiveTaskPanel.tsx';
import type { LiveTaskView } from '@/features/live-task/domain/liveTask.ts';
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
  onPreviewOpen,
}: {
  data: ScorecardData;
  tasks: LiveTaskView[];
  onPreviewOpen: (open: boolean) => void;
}) {
  const model = useLiveTaskController({
    interviewId: data.interviewId,
    canReveal: data.canEdit,
    competencies: data.competencies.map(({ competencyId, name, liveTask }) => ({
      competencyId,
      name,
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
