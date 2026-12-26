import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { FollowView } from '../domain/help.ts';
import { followProblem } from '../services/actions.ts';

export type FollowServices = { followProblem: typeof followProblem };

/** Follows a known problem (AIV-P2-189): one press at a time, and it stays said once it worked. */
export function useFollowController(services: FollowServices = { followProblem }): FollowView {
  const [done, setDone] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [pending, run] = usePending();
  return {
    following: (problem) => problem.following || done.includes(problem.id),
    pending,
    failed,
    onFollow: (problemId) =>
      void run(async () => {
        setFailed(false);
        try {
          await services.followProblem({ problemId });
          setDone((ids) => [...ids, problemId]);
        } catch {
          setFailed(true);
        }
      }),
  };
}
