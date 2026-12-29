import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { DataRequestInput, DataRequestsModel } from '../domain/privacyRequest.ts';
import { requestData } from '../services/privacyRequest.ts';

/** "Export my data" and "Correct my data" (AIV-P5-061): one try at a time, the answer kept on the card. */
export function useDataRequestsController(services = { requestData }): DataRequestsModel {
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [pending, run] = usePending();
  const [result, setResult] = useState<DataRequestsModel['result']>(null);
  const send = (input: DataRequestInput) =>
    run(async () => {
      setResult(null);
      const next = await services.requestData(input).catch(() => 'failed' as const);
      setResult(next);
      // What was typed is kept when it did not go, so it can be sent again.
      if (next === 'sent') {
        setOpen(false);
        setDescription('');
      }
    });
  return {
    open,
    description,
    pending,
    result,
    onOpenChange(next) {
      if (pending) return;
      setOpen(next);
      setResult(null);
    },
    onDescription: setDescription,
    onExport: () => void send({ kind: 'export' }),
    onCorrect: () => void send({ kind: 'correct', description }),
  };
}
