import { useRef, useState } from 'react';
import type { DeleteDataModel, DeleteOpenResult, DeleteRequestResult } from '../domain/deleteData.ts';
import * as actions from '../services/deleteData.ts';

/** The delete-data page's code form (AIV-P2-090, AIV-P1-408): sends the emailed code once per press through the token. */
export function useDeleteDataController(
  token: string,
  opened: DeleteOpenResult,
  services: Pick<typeof actions, 'requestDataDeletion'> = actions,
): DeleteDataModel {
  const [result, setResult] = useState<DeleteRequestResult | null>(null);
  const [pending, setPending] = useState(false);
  const [code, setCode] = useState('');
  // A ref, not state: two presses in one tick both see the state from before.
  const busy = useRef(false);
  async function submit() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setResult(await services.requestDataDeletion(token, code).catch(() => 'failed' as const));
    setPending(false);
    busy.current = false;
  }
  return { opened, result, pending, code, onCode: setCode, onSubmit: () => void submit() };
}
