import { useState } from 'react';
import { isAdminEmail, type FirstAdmin, type FirstAdminResult, type FirstAdminView } from '../domain/firstAdmin.ts';
import { copyLink } from '../services/copyLink.ts';
import { changeFirstAdminAction, resendFirstAdminAction } from '../services/firstAdmin.ts';

/**
 * The first admin's invitation (AIV-P5-084): each action is previewed, then confirmed. The preview-confirm card calls
 * a confirm once until it fails, and the server refuses a second one for the same invitation.
 */
export function useFirstAdminController(workspaceId: string, invitation: FirstAdmin | null): FirstAdminView {
  const [open, setOpen] = useState<FirstAdminView['open']>(null);
  const [email, setEmail] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [outcome, setOutcome] = useState<FirstAdminResult | null>(null);
  const done = (result: FirstAdminResult) => {
    setOutcome(result);
    setOpen(null);
  };

  return {
    invitation,
    open,
    onOpenChange: (next) => {
      setOpen(next);
      if (!next) return;
      setEmail('');
      setInvalid(false);
      setPreviewing(false);
      setOutcome(null);
    },
    email,
    onEmailChange: (next) => {
      setEmail(next);
      setInvalid(false);
    },
    invalid,
    previewing,
    onBack: () => setPreviewing(false),
    onConfirmSend: async () => {
      if (!invitation) return false;
      const { id, expiresAt } = invitation;
      done(await resendFirstAdminAction({ workspaceId, invitationId: id, seen: expiresAt.toISOString() }));
    },
    onConfirmChange: async () => {
      if (!invitation) return false;
      if (!previewing) {
        if (isAdminEmail(email)) setPreviewing(true);
        else setInvalid(true);
        return false;
      }
      done(await changeFirstAdminAction({ workspaceId, invitationId: invitation.id, email }));
    },
    outcome,
    onCopy: (link) => void copyLink(link),
  };
}
