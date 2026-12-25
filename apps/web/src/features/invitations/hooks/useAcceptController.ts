import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { AcceptModel, AcceptView } from '../domain/invitation.ts';
import * as actions from '../services/answer.ts';

/** The accept page (AIV-P2-023): "Yes" needs the tick; each answer is sent once. */
export function useAcceptController(
  token: string,
  initial: AcceptView,
  services: Pick<typeof actions, 'acceptInvite' | 'declineInvite'> = actions,
): AcceptModel {
  const [view, setView] = useState(initial);
  const [consent, setConsent] = useState(false);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, run] = usePending();
  const send = (action: typeof services.acceptInvite) =>
    run(async () => {
      setFailed(false);
      const next = await action({ token, consent }).catch(() => null);
      if (next) setView(next);
      else setFailed(true);
    });
  return {
    view,
    consent,
    onConsent: (ticked) => {
      setConsent(ticked);
      setMissing(false);
    },
    onAccept: () => {
      setMissing(!consent);
      if (consent) void send(services.acceptInvite);
    },
    onDecline: () => void send(services.declineInvite),
    pending,
    missing,
    failed,
  };
}
