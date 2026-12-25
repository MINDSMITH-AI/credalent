import { useState } from 'react';
import { usePending } from '@/features/pending';
import {
  MAX_ADD,
  REVIEW_PAGE_SIZE,
  type ChannelsController,
  type ChannelsData,
  type ReviewRow,
} from '../domain/channels.ts';
import * as actions from '../services/channels.ts';
import * as clipboard from '../services/clipboard.ts';

/**
 * The job page's channel cards (AIV-P2-167, AIV-P2-168, AIV-P2-170): every change is previewed or confirmed, and the
 * server's next render is the truth. Nothing is stored in the browser.
 */
export function useChannelsController(
  jobId: string,
  data: ChannelsData,
  onRetry: () => void,
  services = { ...actions, ...clipboard },
): ChannelsController {
  const [turnOnOpen, setTurnOnOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, run] = usePending();
  const [failed, setFailed] = useState(false);
  const [turnOffOpen, setTurnOffOpen] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [dismissing, setDismissing] = useState<ReviewRow | null>(null);

  const all = data.review ?? [];
  const pages = Math.max(1, Math.ceil(all.length / REVIEW_PAGE_SIZE));
  // A dismissed last row leaves the page empty: show the one before it.
  const shown = Math.min(page, pages - 1);
  const waiting = all
    .filter((row) => row.addable)
    .slice(0, MAX_ADD)
    .map((row) => row.id);

  return {
    jobId,
    apiOn: data.apiOn,
    apiLocked: data.apiLocked === true,
    capReached: data.capReached,
    turnOnOpen,
    onTurnOnOpenChange(open) {
      if (pending) return;
      setTurnOnOpen(open);
      setConfirmed(false);
      setFailed(false);
    },
    confirmed,
    onConfirmedChange: setConfirmed,
    pending,
    failed,
    async onTurnOn() {
      // The confirmation is the recruiter's own tick (owner, 23 Dec 2026).
      if (!confirmed) return;
      await run(async () => {
        setFailed(false);
        try {
          // A lock is the plan changing under an open page: the channel was not turned on.
          if (await services.turnOnApiChannel({ jobId, rightToProcessConfirmed: true })) setFailed(true);
          else setTurnOnOpen(false);
        } catch {
          setFailed(true);
        }
      });
    },
    turnOffOpen,
    onTurnOffOpenChange: setTurnOffOpen,
    async onConfirmTurnOff() {
      await services.turnOffApiChannel({ jobId });
      setTurnOffOpen(false);
    },
    copied,
    async onCopyJobId() {
      setCopied(
        await services.copyText(jobId).then(
          () => true,
          () => false,
        ),
      );
    },
    review: {
      rows: data.review && all.slice(shown * REVIEW_PAGE_SIZE, (shown + 1) * REVIEW_PAGE_SIZE),
      total: all.length,
      page: shown,
      pages,
      onPage: setPage,
      onRetry,
      addable: waiting.length,
      blockedByOff: all.some((row) => row.blockedByOff),
      adding,
      onAddingChange: setAdding,
      async onConfirmAdd() {
        // Exactly the ones the preview counted.
        await services.addWaitingArrivals({ jobId, arrivalIds: waiting });
        setAdding(false);
      },
      dismissing,
      onDismiss: setDismissing,
      onDismissClose: () => setDismissing(null),
      async onConfirmDismiss() {
        if (!dismissing) return;
        await services.dismissArrival({ jobId, arrivalId: dismissing.id });
        setDismissing(null);
      },
    },
  };
}
