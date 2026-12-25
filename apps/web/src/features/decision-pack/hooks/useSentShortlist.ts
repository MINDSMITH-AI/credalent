import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { SendPage, SendView } from '../domain/send.ts';
import type * as revoke from '../services/clientShare.ts';
import { copyWhenReady } from '../services/clipboard.ts';
import type * as send from '../services/sendShortlist.ts';

type Services = Pick<typeof send, 'undoSend'> &
  Pick<typeof revoke, 'revokeClientLink' | 'reissueClientLink'> & { copy?: (text: string) => Promise<void> };

/**
 * The shortlist once sent (AIV-P1-268): its links to copy, "Undo send" while its window is open, then "Revoke link" and
 * "Reissue" per link, each with its own reason (AIV-P1-517).
 */
export function useSentShortlist(page: SendPage, services: Services, now: () => number) {
  const router = useRouter();
  const [showSent, setShowSent] = useState(page.sent !== null);
  const [linked, setLinked] = useState<SendView['linked']>(null);
  const [emailed, setEmailed] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [reissueReason, setReissueReason] = useState('');
  const [reissueLocked, setReissueLocked] = useState(false);
  const [reissuing, setReissuing] = useState<string | null>(null);
  const undoUntil = page.sent?.undoUntil?.getTime() ?? 0;
  // Re-rendered when the window ends; a refused late undo closes it at once.
  const [, setWindowEnded] = useState(0);
  const [undoClosed, setUndoClosed] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [undo, setUndo] = useState<SendView['undo']>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeFailed, setRevokeFailed] = useState(false);
  const packId = page.sent?.packId;

  // "Undo send" gives way to "Revoke link" when its window ends; the server refuses a late undo anyway.
  useEffect(() => {
    const left = undoUntil - now();
    if (left <= 0) return;
    const timer = setTimeout(() => setWindowEnded((n) => n + 1), left);
    return () => clearTimeout(timer);
  }, [undoUntil, now]);

  const view: Pick<
    SendView,
    | 'showSent'
    | 'onAnother'
    | 'linked'
    | 'emailed'
    | 'copied'
    | 'onCopy'
    | 'reissueReason'
    | 'reissueLocked'
    | 'onReissueReason'
    | 'reissuing'
    | 'onReissuing'
    | 'onReissue'
    | 'undoOpen'
    | 'undoing'
    | 'undo'
    | 'onUndo'
    | 'revoking'
    | 'revokeFailed'
    | 'onRevoke'
  > = {
    showSent,
    onAnother: () => {
      setShowSent(false);
      setUndo(null);
    },
    linked,
    emailed,
    copied,
    onCopy(url) {
      void (services.copy ?? ((text: string) => copyWhenReady(Promise.resolve(text))))(url).then(
        () => setCopied(url),
        () => setCopied(null),
      );
    },
    reissueReason,
    reissueLocked,
    onReissueReason: setReissueReason,
    reissuing,
    // Each link's card starts with no reason of its own (AIV-P1-517).
    onReissuing: (shareId) => {
      setReissuing(shareId);
      setReissueReason('');
      setReissueLocked(false);
    },
    async onReissue(shareId, client) {
      if (!packId) return;
      const url = await services.reissueClientLink({ jobId: page.jobId, packId, shareId, reason: reissueReason });
      // The card says it did not go through; the old link still works.
      if (typeof url !== 'string') {
        setReissueLocked(url !== null);
        throw new Error('reissue refused');
      }
      setReissuing(null);
      setReissueReason('');
      setLinked([{ client, url }]);
      setEmailed(false);
      setCopied(null);
      router.refresh();
    },
    undoOpen: !undoClosed && undoUntil > now(),
    undoing,
    undo,
    onUndo() {
      if (!packId) return;
      setUndoing(true);
      void services
        .undoSend({ jobId: page.jobId, packId })
        .then(
          (outcome) => {
            setUndo(outcome);
            if (outcome === 'expired') setUndoClosed(true);
            if (outcome === 'undone') {
              // Back to the draft as it was: the ticks, recipients and note are still here.
              setShowSent(false);
              setLinked(null);
            }
            router.refresh();
          },
          () => setUndo('failed'),
        )
        .finally(() => setUndoing(false));
    },
    revoking,
    revokeFailed,
    onRevoke(shareId) {
      if (!packId) return;
      setRevoking(shareId);
      setRevokeFailed(false);
      void services
        .revokeClientLink({ jobId: page.jobId, packId, shareId })
        .then(
          (ok) => {
            setRevokeFailed(!ok);
            if (ok) router.refresh();
          },
          () => setRevokeFailed(true),
        )
        .finally(() => setRevoking(null));
    },
  };
  return {
    view,
    /** A send starts: the last send's links go. */
    onSending() {
      setLinked(null);
      setCopied(null);
    },
    /** A send went through: each link once, to copy (AIV-P1-477), emailed or not, and a fresh undo window. */
    onSent(links: NonNullable<SendView['linked']>, wasEmailed: boolean) {
      setLinked(links.length > 0 ? links : null);
      setEmailed(wasEmailed);
      setShowSent(true);
      setUndo(null);
      setUndoClosed(false);
    },
  };
}
