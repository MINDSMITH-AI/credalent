import { useState } from 'react';
import { subjectProblem, type MessageError, type MessagePage, type MessageView, type When } from '../domain/message.ts';
import type * as actions from '../services/message.ts';

/**
 * "Send all N" (AIV-P2-074): each decision group's reachable people not yet emailed, with that group's own draft, in
 * one confirm card. Nothing is queued but by its Confirm (AGENTS.md 1.5).
 */
export function useSendAllMessages(
  page: MessagePage,
  drafts: MessagePage['drafts'],
  when: When,
  sent: boolean,
  onSent: () => void,
  services: Pick<typeof actions, 'sendAllMessages'>,
): MessageView['all'] {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageError | null>(null);
  const groups = (['advance', 'not_advanced'] as const).flatMap((k) => {
    const to = (page.decisions?.[k] ?? []).filter((p) => p.reachable && !p.delivery);
    return to.length ? [{ kind: k, people: to, ...drafts[k] }] : [];
  });
  const count = groups.reduce((n, g) => n + g.people.length, 0);
  return {
    groups,
    count,
    // Not again once something was sent from this page: the people just emailed would only be skipped.
    canSend:
      page.outbound &&
      !sent &&
      !!page.decisions &&
      count > 0 &&
      groups.every(
        (g) =>
          g.subject.trim() !== '' &&
          g.text.trim() !== '' &&
          !subjectProblem(
            g.subject,
            g.people.map((p) => p.name),
          ),
      ),
    open,
    error,
    onOpenChange(next: boolean) {
      setOpen(next);
      setError(null);
    },
    /** The card's Confirm: marks the request as coming from the confirm card (`confirmed`); the server re-checks everything. */
    async onSend() {
      if (!page.decisions) return;
      const result = await services.sendAllMessages({
        confirmed: true,
        jobId: page.jobId,
        packId: page.decisions.packId,
        sendId: page.sendId,
        when,
        messages: groups.map((g) => ({
          kind: g.kind,
          applicationIds: g.people.map((p) => p.applicationId),
          subject: g.subject,
          text: g.text,
        })),
      });
      if (result.status === 'error') {
        setError(result.error);
        throw new Error(result.error);
      }
      onSent();
      setOpen(false);
    },
  };
}
