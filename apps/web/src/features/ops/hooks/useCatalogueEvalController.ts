import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { usePolling } from '@/features/polling';
import type { CatalogueSaveResult, Refusal } from '../domain/catalogueEditor.ts';
import { EVAL_POLL_MS, type CatalogueEvalViewModel, type EvalView } from '../domain/catalogueEval.ts';
import { runCatalogueEvalAction } from '../services/editCatalogue.ts';

/**
 * "Run the eval" on the draft (AIV-P2-048): asks for a run on the draft's version and the revision the page shows, then
 * reloads the page; while a run is running, the page reloads every few seconds to show its result.
 */
export function useCatalogueEvalController(
  draft: { version: number; revision: number },
  view: EvalView,
): CatalogueEvalViewModel {
  const router = useRouter();
  const [pending, run] = usePending();
  const [error, setError] = useState<Refusal | null>(null);
  const running = view.status === 'running';

  usePolling(running, () => router.refresh(), EVAL_POLL_MS);

  return {
    view,
    pending,
    error,
    onRun: async () => {
      await run(async () => {
        setError(null);
        const result = await runCatalogueEvalAction({ version: draft.version, revision: draft.revision }).catch(
          (): CatalogueSaveResult => ({ ok: false, error: 'failed' }),
        );
        if (!result.ok) setError(result);
        // A success already carries the new page (the action revalidates it); a refusal because a run is in progress
        // reloads, so the page shows that run.
        if (!result.ok && result.error === 'eval_running') router.refresh();
      });
    },
  };
}
