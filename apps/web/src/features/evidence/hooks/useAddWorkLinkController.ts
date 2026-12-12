import type { LinkOrigin } from '@credalent/intake';
import { useState, useTransition } from 'react';
import { workLinkSchema, type AddLinkResult, type AddWorkLinkError, type AddWorkLinkView } from '../domain/addLink.ts';
import * as actions from '../services/addLink.ts';

/**
 * "Add a work link" on the profile (AIV-P1-469): the link, where it came from, and Add, the only thing that writes. A
 * link that is not https is refused here and again on the server, with nothing sent or saved; a refused or failed add
 * keeps the dialog open with what was typed. The action's revalidation lists the link with "Reading…".
 */
export function useAddWorkLinkController(
  applicationId: string,
  services: Pick<typeof actions, 'addLink'> = actions,
): AddWorkLinkView {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [origin, setOrigin] = useState<LinkOrigin>('candidate');
  const [error, setError] = useState<AddWorkLinkError | null>(null);
  const [pending, start] = useTransition();
  return {
    open,
    onOpenChange(next) {
      if (pending) return;
      setOpen(next);
      if (!next) return;
      setUrl('');
      setOrigin('candidate');
      setError(null);
    },
    url,
    onUrlChange: setUrl,
    origin,
    onOriginChange: setOrigin,
    pending,
    error,
    onConfirm() {
      if (!workLinkSchema.safeParse(url).success) return setError('invalidUrl');
      start(async () => {
        // A throw would reach the error boundary and take the typed link with it.
        const result = await services
          .addLink({ applicationId, url, origin })
          .catch((): AddLinkResult => ({ ok: false, error: 'failed' }));
        setError(result.ok ? null : result.error);
        if (result.ok) setOpen(false);
      });
    },
  };
}
