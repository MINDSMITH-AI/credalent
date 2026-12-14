'use client';

import { DeleteDataPage } from '@/features/delete-data/components/DeleteDataPage.tsx';
import { PortalFrame } from '@/features/evidence-portal/components/PortalPage.tsx';
import type { DeleteOpenResult } from '@/features/delete-data/domain/deleteData.ts';
import { useDeleteDataController } from '@/features/delete-data/hooks/useDeleteDataController.ts';

export function DeleteData({ token, opened }: { token: string; opened: DeleteOpenResult }) {
  const model = useDeleteDataController(token, opened);
  return (
    <PortalFrame>
      <DeleteDataPage model={model} />
    </PortalFrame>
  );
}
