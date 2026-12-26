'use client';

import { AssignDialog } from '@/features/ops/components/SupportDialogs.tsx';
import { SupportAccessPanel } from '@/features/ops/components/SupportAccessPanel.tsx';
import { SupportRequestView } from '@/features/ops/components/SupportRequestView.tsx';
import type { SavedAnswer, SupportDetail } from '@/features/ops/domain/support.ts';
import { useAssignController } from '@/features/ops/hooks/useAssignController.ts';
import { useGroupController } from '@/features/ops/hooks/useProblemControllers.ts';
import { useReplyController } from '@/features/ops/hooks/useReplyController.ts';
import { useSolveController } from '@/features/ops/hooks/useSolveController.ts';
import { useSupportAccessController } from '@/features/ops/hooks/useSupportAccessController.ts';
import { useTakeController } from '@/features/ops/hooks/useSupportListController.ts';

/** One request and everything an operator does with it (AIV-P2-188). */
export function RequestClient({ request, answers }: { request: SupportDetail; answers: SavedAnswer[] }) {
  const reply = useReplyController(request.id);
  const solve = useSolveController(request.id);
  const take = useTakeController();
  const assign = useAssignController();
  const group = useGroupController(request.id);
  const access = useSupportAccessController({ workspaceId: request.access?.workspaceId ?? '', requestId: request.id });
  return (
    <>
      <SupportRequestView
        request={request}
        answers={answers}
        reply={reply}
        group={group}
        solve={solve}
        {...take}
        onAssign={assign.onOpen}
        access={request.access && <SupportAccessPanel panel={request.access} view={access} />}
      />
      <AssignDialog view={assign} team={request.team} me={request.me} />
    </>
  );
}
