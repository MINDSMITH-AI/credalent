import type { ClientChoice, ClientResponse } from '@credalent/decisions';
import { useTimeZone } from '@credalent/i18n/react';
import { useState } from 'react';
import { decidedCount, emptyJoin, joinIncomplete, joinRanges, needsText, type JoinDraft } from '../domain/client.ts';
import type { ClientChoicesView } from '../domain/pack.ts';
import * as actions from '../services/clientDecisions.ts';

/**
 * The client's answer per candidate on the shortlist (AIV-P2-014; AIV-P1-269: Interview, Not now or Question, a Question
 * with its text; AIV-P1-551: an optional reason with any answer). "Review feedback" needs an answer for everyone and a
 * Question's text, names who has none, then shows the answers and reasons to confirm (AIV-P1-515), and sends once on confirm; after that the page is read-only. An answer changes nothing by itself: the recruiter acts on it.
 */
export function useClientChoicesController(
  token: string,
  candidateIds: readonly string[],
  sent: { respondedAt: Date | null; responses: ClientResponse[] },
  services = actions,
): ClientChoicesView {
  const [choices, setChoices] = useState<Record<string, ClientChoice | undefined>>(() =>
    Object.fromEntries(sent.responses.map((r) => [r.candidateId, r.choice])),
  );
  const [feedback, setFeedback] = useState<Record<string, string>>(() =>
    Object.fromEntries(sent.responses.map((r) => [r.candidateId, r.feedback ?? ''])),
  );
  const timeZone = useTimeZone();
  const [joins, setJoins] = useState<Record<string, JoinDraft>>({});
  const [sentJoins, setSentJoins] = useState<ClientChoicesView['sentJoins']>(() =>
    Object.fromEntries(sent.responses.map((r) => [r.candidateId, { willJoin: r.willJoin, times: r.times }])),
  );
  const [missing, setMissing] = useState<string[]>([]);
  const [asked, setAsked] = useState(false);
  const [sentAt, setSentAt] = useState(sent.respondedAt);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ClientChoicesView['error']>(null);
  const [confirming, setConfirming] = useState(false);
  const joinsToFix = () =>
    candidateIds.filter((id) => choices[id] === 'interview' && joinIncomplete(joins[id] ?? emptyJoin()));
  // Joining and its times go with Interview only (AIV-P1-282), as UTC ranges from the page's time zone.
  const joining = (id: string) => {
    const join = joins[id] ?? emptyJoin();
    return { willJoin: join.willJoin, times: joinRanges(join, timeZone) };
  };

  return {
    choices,
    feedback,
    confirming: confirming && !sentAt,
    onCancel: () => setConfirming(false),
    onChoose(candidateId, choice) {
      setChoices((c) => ({ ...c, [candidateId]: choice }));
      setMissing((m) => m.filter((id) => id !== candidateId));
    },
    onFeedback: (candidateId, text) => setFeedback((f) => ({ ...f, [candidateId]: text })),
    joins: Object.fromEntries(candidateIds.map((id) => [id, joins[id] ?? emptyJoin()])),
    onJoin: (candidateId, join) => setJoins((j) => ({ ...j, [candidateId]: join })),
    sentJoins,
    joinToFix: asked ? joinsToFix() : [],
    missing,
    // Asked for only once a send found it empty, so the field does not scold while it is being written.
    needsText: asked ? needsText(candidateIds, choices, feedback) : [],
    decided: decidedCount(candidateIds, choices, feedback),
    sentAt,
    pending,
    error,
    onSend() {
      if (pending || sentAt) return;
      const unchosen = candidateIds.filter((id) => !choices[id]);
      setMissing(unchosen);
      setAsked(true);
      setError(null);
      if (unchosen.length > 0 || needsText(candidateIds, choices, feedback).length > 0 || joinsToFix().length > 0)
        return;
      setConfirming(true);
    },
    // SAFETY: only the confirm sends; onSend only checks and shows the answers (AIV-P1-515).
    onConfirm() {
      if (pending || sentAt) return Promise.resolve();
      // Backstop: the answers are frozen while confirming, but send only what still passes the checks.
      if (
        candidateIds.some((id) => !choices[id]) ||
        needsText(candidateIds, choices, feedback).length > 0 ||
        joinsToFix().length > 0
      ) {
        setConfirming(false);
        return Promise.resolve();
      }
      setPending(true);
      const responses = candidateIds.map((candidateId) => ({
        candidateId,
        choice: choices[candidateId] as ClientChoice,
        // AIV-P1-551: the reason goes with any answer when one is written; a Question needs its text (`needsText`).
        ...(feedback[candidateId]?.trim() && { feedback: feedback[candidateId]?.trim() }),
        ...(choices[candidateId] === 'interview' && joining(candidateId)),
      }));
      return services
        .sendClientDecisions({ token, responses })
        .then(
          (result) => {
            if (result.status === 'sent') {
              setSentAt(result.respondedAt);
              setSentJoins(
                Object.fromEntries(
                  responses.map((r) => [r.candidateId, { willJoin: r.willJoin ?? false, times: r.times ?? [] }]),
                ),
              );
            } else {
              setConfirming(false);
              if (result.status === 'incomplete') setMissing(result.missing);
              else setError(result.status);
            }
          },
          () => {
            setConfirming(false);
            setError('failed');
          },
        )
        .finally(() => setPending(false));
    },
  };
}
