import { useEffect, useRef, useState } from 'react';
import { usePending } from '@/features/pending';
import type { InvoiceDocument, InvoiceRefusal, InvoiceResult } from '../domain/invoices.ts';
import type { CreditPreview, InvoiceAction, InvoiceActionsView } from '../domain/invoiceViews.ts';
import { reasonReady } from '../domain/workspaces.ts';
import {
  issueCredit,
  markPaid,
  previewCredit,
  sendInvoiceToContact,
  sendReminder,
  undoSend,
} from '../services/invoices.ts';

const failed = () => ({ ok: false, error: 'failed' }) as const;

/**
 * What finance does with an invoice (AIV-P5-051, AIV-P5-069), each in its own confirm dialog. One request key per opening,
 * so pressing Confirm twice, or again after a lost answer, does it once. `first` is the dialog a list's row action opens.
 */
export function useInvoiceActionsController(
  invoice: InvoiceDocument,
  { first, undoSeconds, today }: { first: InvoiceAction | null; undoSeconds: number; today: string },
): InvoiceActionsView {
  const ref = { workspaceId: invoice.workspaceId, id: invoice.id };
  const [open, setOpen] = useState<InvoiceAction | null>(first);
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [refusal, setRefusal] = useState<InvoiceRefusal | null>(null);
  const [done, setDone] = useState<InvoiceActionsView['done']>(null);
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [all, setAll] = useState(false);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<CreditPreview | null>(null);
  const [previewing, runPreview] = usePending();
  const [undoing, runUndo] = usePending();
  // Counts what was asked: an answer to a choice edited since is dropped.
  const asked = useRef(0);

  // The server says how long is left; when it runs out the button goes, and the server refuses a late press anyway.
  const [overFor, setOverFor] = useState<number | null>(null);
  const until = invoice.undoUntil?.getTime() ?? null;
  useEffect(() => {
    if (until === null) return;
    const timer = setTimeout(() => setOverFor(until), undoSeconds * 1000);
    return () => clearTimeout(timer);
  }, [until, undoSeconds]);

  const choice = () =>
    all
      ? ('all' as const)
      : Object.entries(quantities)
          .filter(([, text]) => text.trim() !== '' && text.trim() !== '0')
          .map(([lineId, text]) => ({ lineId, quantity: Number(text) }));
  const editChoice = (edit: () => void) => {
    asked.current += 1;
    edit();
    setPreview(null);
    setRefusal(null);
  };

  const confirm = (action: InvoiceAction, work: () => Promise<InvoiceResult<unknown>>) => async () => {
    const result = await work().catch(failed);
    if (!result.ok) {
      setRefusal(result.error);
      return false;
    }
    setOpen(null);
    setDone(action);
    return true;
  };

  return {
    open,
    onOpenChange: (action: InvoiceAction) => (next: boolean) => {
      asked.current += 1;
      setOpen(next ? action : null);
      if (!next) return;
      setRequestKey(crypto.randomUUID());
      setRefusal(null);
      setDone(null);
      setPaidOn(today);
      setReference('');
      setQuantities({});
      setAll(false);
      setReason('');
      setPreview(null);
    },
    refusal,
    done,
    onSend: confirm('send', () => sendInvoiceToContact({ ...ref, requestKey, version: invoice.version })),
    onRemind: confirm('remind', () => sendReminder({ ...ref, requestKey, version: invoice.version })),
    paid: {
      paidOn,
      reference,
      today,
      onPaidOnChange: setPaidOn,
      onReferenceChange: setReference,
      ready: paidOn !== '' && paidOn <= today && reference.trim() !== '',
      onConfirm: confirm('paid', () => markPaid({ ...ref, requestKey, paidOn, reference })),
    },
    credit: {
      quantities,
      all,
      reason,
      preview,
      previewing,
      onQuantityChange: (lineId: string, value: string) =>
        editChoice(() => setQuantities((now) => ({ ...now, [lineId]: value }))),
      onAllChange: (next: boolean) => editChoice(() => setAll(next)),
      onReasonChange: setReason,
      onPreview: () => {
        const chosen = choice();
        if (
          chosen !== 'all' &&
          (chosen.length === 0 || chosen.some((c) => !Number.isInteger(c.quantity) || c.quantity < 1))
        )
          return setRefusal('credit_invalid');
        asked.current += 1;
        const request = asked.current;
        void runPreview(async () => {
          const result = await previewCredit({ ...ref, choice: chosen }).catch(failed);
          if (request !== asked.current) return;
          setPreview(result.ok ? result.value : null);
          setRefusal(result.ok ? null : result.error);
        });
      },
      ready: preview !== null && reasonReady(reason),
      onConfirm: confirm('credit', () =>
        issueCredit({
          ...ref,
          choice: choice(),
          requestKey,
          version: invoice.version,
          reason,
          totalMinor: preview?.totalMinor ?? 0,
        }),
      ),
    },
    undo: {
      offered: until !== null && overFor !== until,
      pending: undoing,
      onUndo: () =>
        void runUndo(async () => {
          const result = await undoSend(ref).catch(failed);
          setRefusal(result.ok ? null : result.error);
          setDone(result.ok ? 'undo' : null);
        }),
    },
  };
}
