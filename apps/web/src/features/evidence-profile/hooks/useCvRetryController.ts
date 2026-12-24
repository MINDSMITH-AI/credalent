import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { usePolling } from '@/features/polling';
import {
  LIVE_REFRESH_LIMIT_MS,
  LIVE_REFRESH_MS,
  REASSESS_WAIT_MS,
  retryKey,
  type CvRetryView,
  type RetryResult,
  type RetryTarget,
} from '../domain/cvStatus.ts';
import { retryCv } from '../services/retryCv.ts';

// shortcut: a re-assess with no new evidence stores no new score (AIV-P1-260), so the row says "Assessing again" for
// REASSESS_WAIT_MS, and a re-score that lands later (a first full re-map after deploy, a busy queue) shows only on
// reload, as a reload forgets the line; store a request marker on the server (or a "served at" on the newest mapping
// run) if recruiters find either misleading.
/**
 * "Try again" on a CV that could not be read or assessed (AIV-P1-134, AIV-P1-165), for the ranking and the profile;
 * the page then refreshes and says "Reading the CV…" or "Assessing the evidence…". Also a scored row's "Re-assess"
 * (AIV-P1-201): `scoredAt` gives the row's last score time, and the row says it is assessed again until that changes.
 */
export function useCvRetryController(scoredAt?: (target: RetryTarget) => number | undefined): CvRetryView {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<{ key: string; error: 'refused' | 'failed' | 'quota_reached' } | null>(null);
  const [queued, setQueued] = useState<{ target: RetryTarget; scoredAt: number | undefined } | null>(null);
  // Still waiting while the row's score is the one it had when re-assess was pressed.
  const waiting = queued !== null && scoredAt?.(queued.target) === queued.scoredAt;
  // A scored row stays scored while it is re-assessed, so nothing else keeps the page refreshing for its new score.
  useLiveRefresh(waiting);
  useEffect(() => {
    if (!queued) return;
    const timer = setTimeout(() => {
      setQueued(null);
      // A hidden tab was not refreshed meanwhile (usePolling): read once more, so a new score is not left unseen.
      router.refresh();
    }, REASSESS_WAIT_MS);
    return () => clearTimeout(timer);
  }, [queued, router]);
  return {
    pending,
    problemFor: (target) => (problem?.key === retryKey(target) ? problem.error : null),
    queuedFor: (target) => waiting && retryKey(queued.target) === retryKey(target),
    onRetry: (target) =>
      start(async () => {
        // A throw would reach the error boundary and take the page with it.
        const result: RetryResult = await retryCv(target).catch(() => ({ ok: false, error: 'failed' }) as const);
        // Refused: it is no longer failed (another retry, or the worker got there first); the refresh shows what it is.
        const error = result.ok ? null : result.error;
        setProblem(
          error && {
            key: retryKey(target),
            // Evidence checks are a quota: any lock reads as the month's being used up.
            error: error === 'invalid' ? 'failed' : error === 'feature_not_in_plan' ? 'quota_reached' : error,
          },
        );
        if (target.kind === 'reassess' || target.kind === 'reread')
          setQueued(result.ok ? { target, scoredAt: scoredAt?.(target) } : null);
        router.refresh();
      }),
  };
}

/**
 * Refreshes the page's server data every few seconds while `active` (a CV is being read or assessed), so the ranking
 * and an open profile update on their own (AIV-P1-165 §7; the pattern of useCatalogueEvalController). It stops after
 * `LIVE_REFRESH_LIMIT_MS` of refreshing in a visible tab, so a CV stuck where the page cannot see it does not reload the ranking forever.
 * shortcut: a fixed limit, then nothing until a reload; back off instead if recruiters leave pages open that long.
 */
export function useLiveRefresh(active: boolean) {
  const router = useRouter();
  usePolling(
    active,
    (run) => {
      router.refresh();
      return run * LIVE_REFRESH_MS < LIVE_REFRESH_LIMIT_MS;
    },
    LIVE_REFRESH_MS,
  );
}
