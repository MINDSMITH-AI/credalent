import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { CatalogueSaveResult, DraftModel, Refusal } from '../domain/catalogueEditor.ts';
import {
  decisionInput,
  mergeTargets,
  queuePage,
  type ProposalRow,
  type ReviewDialog,
  type ReviewView,
} from '../domain/skillReview.ts';
import { mergeSkillProposalAction } from '../services/editCatalogue.ts';
import { rejectSkillProposalAction } from '../services/skillReview.ts';

/**
 * The review queue's Merge and Reject dialogs (AIV-P1-558): each needs the operator's reason (at least 10 characters),
 * is applied at once and audited, and the action revalidates the page. A merge names the version the page showed, so
 * one after another operator's save is refused (`stale`), never overwrites.
 */
export function useSkillReviewController(rows: ProposalRow[], draft: DraftModel): ReviewView {
  const [dialog, setDialog] = useState<ReviewDialog | null>(null);
  const [error, setError] = useState<Refusal | null>(null);
  const [pending, run] = usePending();
  const [page, setPage] = useState(0);
  const targets = mergeTargets(draft);

  const close = () => {
    setDialog(null);
    setError(null);
  };
  return {
    ...queuePage(rows, page),
    onPage: setPage,
    targets,
    dialog,
    error,
    pending,
    onOpen: (kind, row) => {
      setError(null);
      setDialog({ kind, id: row.id, name: row.name, skillKey: row.nearest[0]?.key ?? '', reason: '' });
    },
    onChange: (patch) => setDialog((d) => d && { ...d, ...patch }),
    onClose: close,
    onSave: async () => {
      if (!dialog) return;
      const { schema, input } = decisionInput(dialog, draft);
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        const field = parsed.error.issues.some((i) => i.path[0] === 'skillKey') ? 'key' : 'reason';
        return setError({ ok: false, error: 'invalid', field });
      }
      await run(async () => {
        setError(null);
        try {
          const result: CatalogueSaveResult =
            dialog.kind === 'merge' ? await mergeSkillProposalAction(input) : await rejectSkillProposalAction(input);
          if (result.ok) close();
          else setError(result);
        } catch {
          setError({ ok: false, error: 'failed' });
        }
      });
    },
  };
}
