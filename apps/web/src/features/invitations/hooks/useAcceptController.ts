import { useRef, useState } from 'react';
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
  const [pending, setPending] = useState(false);
  // A ref, not state: two presses in one tick both see the state from before.
  const busy = useRef(false);
  async function send(action: typeof services.acceptInvite) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setFailed(false);
    const next = await action({ token, consent }).catch(() => null);
    if (next) setView(next);
    else setFailed(true);
    setPending(false);
    busy.current = false;
  }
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
