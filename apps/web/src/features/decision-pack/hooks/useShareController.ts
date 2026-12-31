import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { recipientSchema, type ClientLinks, type ShareView } from '../domain/pack.ts';
import * as actions from '../services/clientShare.ts';
import { useRecipients } from './useRecipients.ts';

/**
 * "Share pack" and "Revoke link" on the pack (AIV-P2-013, AIV-P1-218): 1 to 10 people, each a name and an email, the
 * job's hiring owner offered first, then Confirm in the preview, the only thing that sends. A confirm with a row wrong
 * says which and sends nothing to anyone; a failure keeps what was typed. With sending off here each link comes back
 * once, to copy.
 */
export function useShareController(
  pack: { jobId: string; packId: string },
  hiringOwner: ClientLinks['hiringOwner'] = null,
  services = actions,
): ShareView {
  const router = useRouter();
  const { valid, reset, clearErrors, ...rows } = useRecipients(hiringOwner, recipientSchema);
  const [open, setOpen] = useState(false);
  const [rawData, setRawData] = useState(false);
  const [reason, setReason] = useState('');
  const [sentTo, setSentTo] = useState<ShareView['sentTo']>(null);
  const [linked, setLinked] = useState<ShareView['linked']>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeFailed, setRevokeFailed] = useState(false);

  return {
    open,
    onOpenChange(next) {
      setOpen(next);
      clearErrors();
      setRawData(false);
    },
    ...rows,
    rawData,
    reason,
    onReasonChange: setReason,
    async onConfirm() {
      const recipients = valid();
      if (!recipients) return false;
      const result = await services.shareWithClient({ jobId: pack.jobId, packId: pack.packId, recipients, reason });
      if ('feature' in result) throw new Error(result.error);
      if (result.status === 'error') {
        setRawData(result.error === 'rawData');
        // Rejecting shows the card's "nothing was sent" message and keeps the dialog open.
        throw new Error(result.error);
      }
      if (result.status === 'linked') setLinked(result.links);
      setSentTo(result.status === 'sent' ? recipients.map((r) => r.email) : null);
      setOpen(false);
      reset();
      setReason('');
      router.refresh();
      return true;
    },
    sentTo,
    linked,
    onDismissLinked: () => setLinked(null),
    revoking,
    revokeFailed,
    onRevoke(shareId) {
      setRevoking(shareId);
      setRevokeFailed(false);
      void services
        .revokeClientLink({ jobId: pack.jobId, packId: pack.packId, shareId })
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
}
