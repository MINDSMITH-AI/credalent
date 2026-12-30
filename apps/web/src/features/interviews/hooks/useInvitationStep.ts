import { useState } from 'react';
import { copyText } from '@/features/members';
import type { InterviewRow } from '../domain/interviews.ts';
import type { InvitationDraft, InvitationError } from '../domain/invitation.ts';
import type { ScheduleView } from '../domain/schedule.ts';
import { invitationRecipient, sendInterviewInvitation } from '../services/interviewInvitation.ts';
import { createInterviewLink } from '../services/interviewLink.ts';

export type InvitationServices = {
  sendInterviewInvitation?: typeof sendInterviewInvitation;
  invitationRecipient?: typeof invitationRecipient;
  createInterviewLink?: typeof createInterviewLink;
  copyText?: typeof copyText;
};

/** The candidate's invitation, as the preview shows it. */
export const invitationDraft = (of: InterviewRow, scheduledAt: string, interviewer: string): InvitationDraft => ({
  interviewId: of.id,
  candidate: of.candidate,
  job: of.job,
  round: of.round,
  roundName: of.roundName,
  interviewer,
  scheduledAt,
  competencies: of.competencies,
  moved: of.moved || (of.scheduledAt !== null && of.scheduledAt !== scheduledAt),
});

/**
 * The candidate's invitation after a time is saved (AIV-P2-090): where email can be sent, "Send invitation" sends it;
 * where it cannot, "Create link" (AIV-P1-307) shows the link and the invitation text once, to copy and send by hand,
 * kept in no storage and dropped when the panel closes.
 */
export function useInvitationStep(services: InvitationServices, canInvite: boolean) {
  const [invitation, setInvitation] = useState<InvitationDraft | null>(null);
  const [error, setError] = useState<InvitationError | null>(null);
  const [created, setCreated] = useState<ScheduleView['created']>(null);
  const [copied, setCopied] = useState<ScheduleView['copied']>(null);
  // Kept with the draft it was read for, so a late answer never shows one candidate's address on another's preview.
  const [read, setRead] = useState<{ for: InvitationDraft; stored: ScheduleView['stored'] } | null>(null);
  return {
    invitation,
    error,
    created,
    copied,
    stored: read && read.for === invitation ? read.stored : null,
    show(draft: InvitationDraft) {
      setInvitation(draft);
      const of = { interviewId: draft.interviewId, scheduledAt: draft.scheduledAt };
      void (services.invitationRecipient ?? invitationRecipient)(of).then(
        (stored) => setRead({ for: draft, stored: stored ?? 'unread' }),
        () => setRead({ for: draft, stored: 'unread' }),
      );
    },
    reset() {
      setInvitation(null);
      setError(null);
      setCreated(null);
      setCopied(null);
    },
    async onCopy(what: 'link' | 'message') {
      if (!created) return;
      const value = what === 'link' ? created.url : created.text;
      setCopied(
        await (services.copyText ?? copyText)(value).then(
          () => what,
          () => 'failed' as const,
        ),
      );
    },
    /** Sends the email, or creates the link where email is off; false when refused, which the card shows. */
    async send(): Promise<'sent' | 'linked' | false> {
      if (!invitation) return false;
      setError(null);
      const of = { interviewId: invitation.interviewId, scheduledAt: invitation.scheduledAt };
      if (!canInvite) {
        // "Create link" (AIV-P1-307): shown once, in this state only, and cleared when the panel closes.
        const made = await (services.createInterviewLink ?? createInterviewLink)(of);
        if (!made.ok) {
          setError(made.error);
          return false;
        }
        setCreated({ url: made.url, text: made.text, name: invitation.candidate });
        return 'linked';
      }
      const result = await (services.sendInterviewInvitation ?? sendInterviewInvitation)(of);
      if (result.ok) return 'sent';
      // A refusal is shown in the card, which is ready again at once.
      setError(result.error);
      return false;
    },
  };
}
