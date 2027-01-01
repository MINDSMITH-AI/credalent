import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { usePending } from '@/features/pending';
import type { SendPage, SendResult, SendView } from '../domain/send.ts';
import * as revoke from '../services/clientShare.ts';
import * as send from '../services/sendShortlist.ts';
import { useSentShortlist } from './useSentShortlist.ts';
import { useShortlistDraft } from './useShortlistDraft.ts';

/**
 * The send page's controller (AIV-P1-268): the draft (`useShortlistDraft`), its preview and "Send", the only thing that
 * shares, then the sent shortlist (`useSentShortlist`). A failed send keeps what was typed and says nothing was sent.
 */
export function useSendShortlistController(
  page: SendPage,
  services: Pick<typeof send, 'sendShortlist' | 'previewShortlist' | 'undoSend' | 'previewShortlistEmail'> &
    Pick<typeof revoke, 'revokeClientLink' | 'reissueClientLink'> & { copy?: (text: string) => Promise<void> } = {
    ...send,
    ...revoke,
  },
  now: () => number = Date.now,
): SendView {
  const router = useRouter();
  const draft = useShortlistDraft(page);
  const sent = useSentShortlist(page, services, now);
  const [previewing, setPreviewing] = useState(false);
  const previews = useRef(0);
  const [clientPage, setClientPage] = useState<SendView['clientPage']>({ status: 'loading' });
  const [pending, run] = usePending();
  const [error, setError] = useState<SendView['error']>(null);
  const [confirming, setConfirming] = useState(false);
  const [emailPreview, setEmailPreview] = useState<SendView['email']>({ status: 'off' });
  const [reason, setReason] = useState('');

  return {
    ...draft.view,
    ...sent.view,
    previewing,
    onPreview(open) {
      setPreviewing(open);
      if (!open || draft.candidateIds.length === 0) return;
      setClientPage({ status: 'loading' });
      const asked = ++previews.current;
      const { candidateIds, recommended, answerBy, note } = draft.input;
      void services
        .previewShortlist({
          jobId: page.jobId,
          candidateIds,
          recommended,
          answerBy,
          note,
          recipientName: draft.view.recipients[0]?.name.trim() ?? '',
        })
        .catch(() => null)
        .then((view) => {
          // An earlier draft's page answering late is never shown for this one.
          if (asked === previews.current) setClientPage(view ? { status: 'ready', view } : { status: 'failed' });
        });
    },
    clientPage,
    canSend: draft.complete && !pending,
    pending,
    error,
    confirming,
    onConfirming(open) {
      setConfirming(open);
      // The email as it will leave (AIV-P1-551), from the server's template; where none leaves, nothing to show.
      if (!open || !page.outbound) return;
      setEmailPreview({ status: 'loading' });
      void services
        .previewShortlistEmail({
          jobId: page.jobId,
          candidateIds: draft.candidateIds,
          recipientName: draft.view.recipients[0]?.name.trim() ?? '',
        })
        .then(setEmailPreview, () => setEmailPreview({ status: 'off' }));
    },
    email: emailPreview,
    reason,
    onReasonChange: setReason,
    async onSend() {
      if (!draft.complete) return;
      await run(async () => {
        setError(null);
        sent.onSending();
        const result: SendResult | FeatureLock = await services.sendShortlist({
          jobId: page.jobId,
          ...draft.input,
          reason,
        });
        setConfirming(false);
        // The page shows the locked state; this is a plan that changed while it was open.
        if ('feature' in result) return setError('failed');
        if (result.status === 'error') return setError(result.error);
        setReason('');
        sent.onSent(result.links, result.status === 'sent');
        setPreviewing(false);
        router.refresh();
      });
    },
  };
}
