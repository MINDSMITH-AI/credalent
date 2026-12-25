import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { DeleteDataModel, DeleteOpenResult, DeleteRequestResult } from '../domain/deleteData.ts';
import * as actions from '../services/deleteData.ts';

/** The delete-data page's code form (AIV-P2-090, AIV-P1-408): sends the emailed code once per press through the token. */
export function useDeleteDataController(
  token: string,
  opened: DeleteOpenResult,
  services: Pick<typeof actions, 'requestDataDeletion'> = actions,
): DeleteDataModel {
  const [result, setResult] = useState<DeleteRequestResult | null>(null);
  const [pending, run] = usePending();
  const [code, setCode] = useState('');
  const submit = () =>
    run(async () => setResult(await services.requestDataDeletion(token, code).catch(() => 'failed' as const)));
  return { opened, result, pending, code, onCode: setCode, onSubmit: () => void submit() };
}
