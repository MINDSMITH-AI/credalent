import { useState } from 'react';
import type { PreviewPerson, RequestPreviewView } from '../domain/request.ts';
import type * as actions from '../services/evidenceRequest.ts';

/**
 * The preview's one send (AIV-P1-039): the messages as shown, the follow-up choice and the audit reason. With
 * `portalToken`, it is "I sent it" for the one person whose link was shared (AIV-P2-163).
 */
export function useRequestSend(services: Pick<typeof actions, 'sendEvidenceRequests'>) {
  const [followUp, setFollowUp] = useState(true);
  const [reason, setReason] = useState('');
  const [sendError, setSendError] = useState<RequestPreviewView['sendError']>(null);
  const [refusedName, setRefusedName] = useState<string | null>(null);
  return {
    followUp,
    onFollowUpChange: setFollowUp,
    reason,
    onReasonChange: setReason,
    sendError,
    refusedName,
    clearError: () => setSendError(null),
    /** A new opening: follow-up on, and the reason filled in like the other previews' (AIV-P1-689). */
    reset(defaultReason: string) {
      setFollowUp(true);
      setSendError(null);
      setReason(defaultReason);
      setRefusedName(null);
    },
    /** Resolves once sent; rejects with the refusal, which the preview shows, so Send can be pressed again. */
    async send(people: PreviewPerson[], portalToken?: string) {
      setSendError(null);
      if (!portalToken) setRefusedName(null);
      const requests = people.map(({ requestId, message, listedProfile }) => ({
        requestId,
        message,
        ...(portalToken && { portalToken }),
        ...(listedProfile === false && { withoutListedProfile: true }),
      }));
      const outcome = await services
        .sendEvidenceRequests({ requests, followUp, reason })
        .catch(() => ({ status: 'failed' as const }));
      if (outcome.status === 'sent') return;
      // The name is joined here from the people shown: the server returns the opaque request id only (AGENTS.md 1.2).
      if (!portalToken && outcome.status === 'noEmail')
        setRefusedName(people.find((p) => p.requestId === outcome.requestId)?.name ?? null);
      setSendError(outcome.status);
      throw new Error(outcome.status);
    },
  };
}
