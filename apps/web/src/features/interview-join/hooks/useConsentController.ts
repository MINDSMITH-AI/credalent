import { useRef, useState } from 'react';
import type { ConsentChoice, ConsentModel, ConsentResult } from '../domain/consent.ts';
import type { JoinView } from '../domain/joinInterview.ts';
import * as actions from '../services/recordConsent.ts';

const NO: ConsentChoice = { transcription: false, challenges: false, extraTime: false };

/** The candidate's answers (AIV-P1-200): saved together, each save a new answer; "Stop transcription" after the start. */
export function useConsentController(
  token: string,
  initial: JoinView,
  services: Pick<typeof actions, 'recordConsent'> = actions,
): ConsentModel {
  const [page, setPage] = useState(initial);
  const [choice, setChoice] = useState<ConsentChoice>(initial.consent ?? NO);
  const [result, setResult] = useState<ConsentResult | null>(null);
  const [pending, setPending] = useState(false);
  // A ref, not state: two presses in one tick both see the state from before.
  const busy = useRef(false);
  async function send(answers: ConsentChoice) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    const outcome = await services
      .recordConsent({ token, version: page.consentWording, ...answers })
      .catch(() => ({ status: 'failed' }) as const);
    if (outcome.status === 'saved') {
      setPage(outcome.page);
      setChoice(outcome.page.consent ?? NO);
    }
    setResult(outcome);
    setPending(false);
    busy.current = false;
  }
  return {
    wording: page.consentWording,
    choice,
    answered: page.consent !== null,
    started: page.started,
    transcribing: page.consent?.transcription === true,
    pending,
    result,
    onChange: (patch) => setChoice((now) => ({ ...now, ...patch })),
    onSave: () => void send(choice),
    onStop: () => void send({ ...(page.consent ?? NO), transcription: false }),
  };
}
