'use client';

import { DeleteDataPage } from '@/features/delete-data/components/DeleteDataPage.tsx';
import type { DeleteOpenResult } from '@/features/delete-data/domain/deleteData.ts';
import { useDeleteDataController } from '@/features/delete-data/hooks/useDeleteDataController.ts';

export function DeleteData({ token, opened }: { token: string; opened: DeleteOpenResult }) {
  return <DeleteDataPage model={useDeleteDataController(token, opened)} />;
}
