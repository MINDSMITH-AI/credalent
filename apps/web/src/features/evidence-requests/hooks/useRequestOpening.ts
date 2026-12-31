import { useRef } from 'react';
import type { Candidate } from '../domain/previewPerson.ts';
import type { OpenOutcome } from '../domain/request.ts';
import type * as actions from '../services/evidenceRequest.ts';

/**
 * Drafts one request per candidate, one opening at a time: a press while one is drafting is ignored, and a draft that
 * arrives after Cancel, or after a later opening, is dropped.
 */
export function useRequestOpening(services: Pick<typeof actions, 'openEvidenceRequest'>) {
  // The opening a draft belongs to.
  const current = useRef(0);
  // A ref, not state: two presses in one tick both see the state from before, and would race for the same draft.
  const drafting = useRef(false);
  return {
    /** Each candidate's outcome, in order; null when ignored or dropped. `onStart` runs once the opening is taken. */
    async open(candidates: Candidate[], jobId: string, onStart: () => void): Promise<OpenOutcome[] | null> {
      if (drafting.current) return null;
      drafting.current = true;
      onStart();
      const at = ++current.current;
      // shortcut: one server action per person, which the router runs one after another, each maybe waiting on the
      // model; the ranking caps a bulk request at MAX_REQUEST. Move to one batch action, or a worker, if recruiters
      // need more at a time.
      const outcomes = await Promise.all(
        candidates.map(({ candidateId, competencyId, linkSourceId, skillId, questionsOnly }) =>
          services
            .openEvidenceRequest({
              candidateId,
              jobId,
              ...(competencyId && { competencyId }),
              ...(linkSourceId && { linkSourceId }),
              ...(skillId && { skillId }),
              ...(questionsOnly && { questionsOnly }),
            })
            .catch((): OpenOutcome => ({ status: 'failed' })),
        ),
      ).finally(() => {
        // Only the current opening releases the guard: one cancelled earlier must not free a newer one still drafting.
        if (at === current.current) drafting.current = false;
      });
      return at === current.current ? outcomes : null;
    },
    /** A draft still on its way is dropped when it lands, so the next press may open again at once. */
    cancel() {
      current.current++;
      drafting.current = false;
    },
  };
}
