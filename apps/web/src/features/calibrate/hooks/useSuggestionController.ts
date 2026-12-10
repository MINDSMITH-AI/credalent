import { useEffect, useState } from 'react';
import type { SuggestionController, SuggestionView } from '../domain/suggestion.ts';
import * as actions from '../services/suggestion.ts';

/**
 * "Suggested scoring guide change" (AIV-P2-072): asked of the server when the page opens and again when the number of
 * reasons changes (a new "higher" or "lower"), never on an "Agree". "Propose" and "Keep" show the outcome in place.
 * Nothing here changes a score or a rank.
 */
export function useSuggestionController(
  jobId: string,
  /** Null while the page has no calibration to suggest from: nothing is asked. */
  reasons: number | null,
  services: Pick<typeof actions, 'suggestRubricChange' | 'proposeRubricChange' | 'keepRubricVersion'> = actions,
): SuggestionController {
  const key = `${jobId}:${reasons}`;
  const [asked, setAsked] = useState<{ key: string; view: SuggestionView } | null>(null);
  const [chosen, setChosen] = useState<SuggestionView | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<SuggestionController['error']>(null);

  useEffect(() => {
    if (reasons === null) return;
    let live = true;
    const show = (view: SuggestionView) => live && setAsked({ key, view });
    // A throw would reach the error boundary and take the six cards with it.
    services.suggestRubricChange(jobId).then(show, () => show({ status: 'none' }));
    return () => {
      live = false;
    };
  }, [key, jobId, reasons, services]);

  const view: SuggestionView = chosen ?? (asked?.key === key ? asked.view : { status: 'loading' });

  /** Sends one choice; a view replaces the suggestion, a word says why nothing was recorded. */
  async function run(send: () => Promise<SuggestionView | 'stale' | 'failed'>) {
    setPending(true);
    setError(null);
    try {
      const outcome = await send();
      if (typeof outcome === 'string') setError(outcome);
      else setChosen(outcome);
    } catch {
      setError('failed');
    } finally {
      setPending(false);
    }
  }

  return {
    view,
    pending,
    error,
    onPropose() {
      if (view.status !== 'suggested' || pending) return;
      const { rubricVersionId, weights, views, version } = view;
      void run(async () => {
        const sent = await services.proposeRubricChange({ jobId, rubricVersionId, weights, views });
        return sent.ok
          ? { status: 'proposed', version: sent.version, inForce: version, owner: sent.owner }
          : sent.error;
      });
    },
    onKeep() {
      if (view.status !== 'suggested' || pending) return;
      const { rubricVersionId, version } = view;
      void run(async () => {
        const kept = await services.keepRubricVersion({ jobId, rubricVersionId });
        return kept.ok ? { status: 'kept', version } : kept.error;
      });
    },
  };
}
