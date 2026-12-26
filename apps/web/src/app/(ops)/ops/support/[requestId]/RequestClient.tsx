'use client';

import { AssignDialog } from '@/features/ops/components/SupportDialogs.tsx';
import { SupportRequestView } from '@/features/ops/components/SupportRequestView.tsx';
import type { SavedAnswer, SupportDetail } from '@/features/ops/domain/support.ts';
import { useAssignController } from '@/features/ops/hooks/useAssignController.ts';
import { useReplyController } from '@/features/ops/hooks/useReplyController.ts';
import { useSolveController } from '@/features/ops/hooks/useSolveController.ts';
import { useTakeController } from '@/features/ops/hooks/useSupportListController.ts';

/** One request and everything an operator does with it (AIV-P2-188). */
export function RequestClient({ request, answers }: { request: SupportDetail; answers: SavedAnswer[] }) {
  const reply = useReplyController(request.id);
  const solve = useSolveController(request.id);
  const take = useTakeController();
  const assign = useAssignController();
  return (
    <>
      <SupportRequestView
        request={request}
        answers={answers}
        reply={reply}
        solve={solve}
        {...take}
        onAssign={assign.onOpen}
      />
      <AssignDialog view={assign} team={request.team} me={request.me} />
    </>
  );
}
