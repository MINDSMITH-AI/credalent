import { useRef, useState } from 'react';
import { totalsOf } from '@credalent/billing';
import { usePending } from '@/features/pending';
import {
  aedText,
  dueOn,
  lineOf,
  lineProblems,
  type InvoiceDocument,
  type InvoiceRefusal,
  type InvoiceTerms,
} from '../domain/invoices.ts';
import type { InvoiceDraft, InvoiceEditorView } from '../domain/invoiceViews.ts';
import { saveInvoiceDraft } from '../services/invoices.ts';
import { useFocusInvalid } from './useFocusInvalid.ts';

const draftOf = (invoice: InvoiceDocument): InvoiceDraft => ({
  lines: invoice.lines
    .filter((line) => line.kind === 'manual')
    .map((line) => ({
      key: line.id,
      name: line.name ?? '',
      quantity: String(line.quantity),
      unit: aedText(line.unitMinor),
    })),
  periodFrom: invoice.periodFrom,
  periodTo: invoice.periodTo,
  termsDays: invoice.termsDays,
});
const same = (a: InvoiceDraft, b: InvoiceDraft) =>
  a.periodFrom === b.periodFrom &&
  a.periodTo === b.periodTo &&
  a.termsDays === b.termsDays &&
  a.lines.length === b.lines.length &&
  a.lines.every((line, i) => {
    const other = b.lines[i];
    return other && line.name === other.name && line.quantity === other.quantity && line.unit === other.unit;
  });

const NO_PROBLEMS = { name: false, quantity: false, unit: false };

/**
 * A draft invoice's own lines, period and terms (AIV-P5-049). `document` is what the preview shows while typing: its
 * totals are for display, and the server makes them again from the saved lines.
 */
export function useInvoiceEditorController(invoice: InvoiceDocument, today: string): InvoiceEditorView {
  const stored = draftOf(invoice);
  const [draft, setDraft] = useState(stored);
  const [shown, setShown] = useState(false);
  const [refusal, setRefusal] = useState<InvoiceRefusal | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, run] = usePending();
  const { formRef, focusInvalid } = useFocusInvalid();
  const added = useRef(0);
  const dirty = !same(draft, stored);
  // The version the typing started from: after someone else's save, a second press must not overwrite it.
  const [version, setVersion] = useState(invoice.version);
  if (!dirty && version !== invoice.version) setVersion(invoice.version);
  const change = (next: Partial<InvoiceDraft>) => {
    setDraft((now) => ({ ...now, ...next }));
    setRefusal(null);
    setSaved(false);
  };

  const typed = draft.lines.map(lineOf);
  const own = invoice.lines.filter((line) => line.kind !== 'manual');
  const lines = [
    ...own,
    ...typed.flatMap((line, i) =>
      line ? [{ ...line, id: draft.lines[i]?.key ?? '', kind: 'manual' as const, included: null }] : [],
    ),
  ];
  const { periodFrom, periodTo } = draft;
  const periodOk = periodFrom !== '' && periodTo !== '' && periodFrom <= periodTo;
  const document: InvoiceDocument = {
    ...invoice,
    ...(periodOk && { periodFrom, periodTo }),
    termsDays: draft.termsDays,
    // As if it were sent today, which is what the terms are chosen by.
    dueOn: dueOn(today, draft.termsDays),
    lines,
    ...totalsOf(lines, invoice.vatRateBp),
  };

  return {
    draft,
    document,
    dirty,
    saving,
    saved: saved && !dirty,
    refusal,
    /** Shown once a save was tried, so a line is not refused while it is typed. */
    lineErrors: draft.lines.map((line) => (shown ? lineProblems(line) : NO_PROBLEMS)),
    formRef,
    periodError: shown && !periodOk,
    onLineChange: (key: string, field: 'name' | 'quantity' | 'unit', value: string) =>
      change({ lines: draft.lines.map((line) => (line.key === key ? { ...line, [field]: value } : line)) }),
    onAddLine: () => {
      added.current += 1;
      change({ lines: [...draft.lines, { key: `new-${added.current}`, name: '', quantity: '1', unit: '' }] });
    },
    onRemoveLine: (key: string) => change({ lines: draft.lines.filter((line) => line.key !== key) }),
    onPeriodChange: (field: 'periodFrom' | 'periodTo', value: string) => change({ [field]: value }),
    onTermsChange: (termsDays: InvoiceTerms) => change({ termsDays }),
    onCancel: () => {
      setDraft(stored);
      setShown(false);
      setRefusal(null);
    },
    onSave: () => {
      setShown(true);
      const ready = typed.filter((line) => line !== null);
      if (ready.length !== typed.length || !periodOk) return focusInvalid();
      void run(async () => {
        const result = await saveInvoiceDraft({
          workspaceId: invoice.workspaceId,
          id: invoice.id,
          version,
          lines: ready,
          periodFrom,
          periodTo,
          termsDays: draft.termsDays,
        }).catch(() => ({ ok: false, error: 'failed' }) as const);
        if (!result.ok) return setRefusal(result.error);
        // As the server stored them, so a trimmed name does not read as a change.
        setDraft({
          ...draft,
          lines: draft.lines.map((line, i) => {
            const kept = typed[i];
            return kept
              ? { ...line, name: kept.name, quantity: String(kept.quantity), unit: aedText(kept.unitMinor) }
              : line;
          }),
        });
        setShown(false);
        setSaved(true);
      });
    },
  };
}
