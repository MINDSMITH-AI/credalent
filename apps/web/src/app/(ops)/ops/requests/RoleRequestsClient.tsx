'use client';

import { RoleRequestActions } from '@/features/ops/components/RoleRequestActions.tsx';
import { RoleRequestsList } from '@/features/ops/components/RoleRequestsList.tsx';
import type { RoleRequestList } from '@/features/ops/domain/roleRequests.ts';
import { useRoleRequestActionsController } from '@/features/ops/hooks/useRoleRequestActionsController.ts';
import { useRoleRequestsController } from '@/features/ops/hooks/useRoleRequestsController.ts';
import type { RoleRequestRecord } from '@credalent/ops';

export function RoleRequestsClient({ list }: { list: RoleRequestList }) {
  const { onDone, ...view } = useRoleRequestsController();
  return (
    <RoleRequestsList
      list={list}
      {...view}
      renderActions={(request) => <ActionsClient key={request.id} request={request} onDone={onDone} />}
    />
  );
}

function ActionsClient({
  request,
  onDone,
}: {
  request: RoleRequestRecord;
  onDone: (status: 'handled' | 'declined') => void;
}) {
  return <RoleRequestActions request={request} view={useRoleRequestActionsController(request.id, onDone)} />;
}
