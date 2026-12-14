'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { resendEvidenceRequest } from '@/features/evidence-requests';
import type { ResendView } from '../domain/desk.ts';

/**
 * My desk's "Send again" (AIV-P1-170): opens one undelivered request's preview, and sends it again only from its
 * confirm (AGENTS.md 1.5). A sent row leaves at once and the desk reloads; anything but "sent" rejects, so the preview
 * says nothing was sent.
 */
export function useResendController(): ResendView {
  const router = useRouter();
  const [opened, setOpened] = useState<ResendView['opened']>(null);
  const [done, setDone] = useState<ResendView['done']>(null);
  const [sent, setSent] = useState<string[]>([]);
  const [address, setAddress] = useState('');
  const [error, setError] = useState<ResendView['error']>('failed');
  return {
    opened,
    done,
    sent,
    address,
    error,
    onAddressChange: setAddress,
    onOpen(item) {
      setDone(null);
      setError('failed');
      setAddress(item.address ?? '');
      setOpened(item);
    },
    onCancel: () => setOpened(null),
    async onConfirm() {
      if (!opened) return;
      // Only a changed address is sent: the server saves it on the person, audited, and sends there.
      const corrected = address.trim();
      const outcome = await resendEvidenceRequest({
        requestId: opened.requestId,
        ...(corrected && corrected.toLowerCase() !== opened.address ? { address: corrected } : {}),
      });
      if (outcome.status !== 'sent') {
        setError(outcome.status === 'invalidEmail' || outcome.status === 'emailTaken' ? outcome.status : 'failed');
        throw new Error(outcome.status);
      }
      setSent((all) => [...all, opened.requestId]);
      setDone({ candidate: opened.candidate });
      setOpened(null);
      router.refresh();
    },
  };
}
