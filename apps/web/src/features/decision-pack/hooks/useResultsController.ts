import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import type { ClientLinks } from '../domain/pack.ts';
import { resultsRecipientSchema, type ResultsError, type ResultsView } from '../domain/resultsReport.ts';
import { copyWhenReady } from '../services/clipboard.ts';
import * as actions from '../services/results.ts';
import { useRecipients } from './useRecipients.ts';

/**
 * "Email the results" on the pack (AIV-P1-306). Opening it asks the server for the report; Confirm sends only the
 * preview's digest and send id, so what leaves is what the server built and the person saw. A pack that changed in
 * between sends nothing and loads the preview again. A send with no answer may have gone: the page's list of sends is
 * read again and the person told to check it, for as long as the dialog stays open. Its send id belongs to its report: the
 * same report tried again reaches nobody twice, and a changed one is a new send, so it reaches everyone. Where email is
 * off, Confirm copies the report instead.
 */
export function useResultsController(
  pack: { jobId: string; packId: string },
  links: Pick<ClientLinks, 'hiringOwner' | 'outbound'> | null,
  services = { ...actions, copyWhenReady },
): ResultsView {
  const router = useRouter();
  const { valid, reset, clearErrors, ...rows } = useRecipients(links?.hiringOwner ?? null, resultsRecipientSchema);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<ResultsView['preview']>({ status: 'loading' });
  const [error, setError] = useState<ResultsError | null>(null);
  /** The send ids with no answer, by the digest of the report each sent. */
  const [unconfirmed, setUnconfirmed] = useState<Readonly<Record<string, string>>>({});
  const [copied, setCopied] = useState<ResultsView['copied']>(null);
  const ids = { jobId: pack.jobId, packId: pack.packId };

  /** `known`: the unconfirmed sends of this opening. Passed in, as an opening clears the state only after this runs. */
  const load = (known: typeof unconfirmed) => {
    setPreview({ status: 'loading' });
    return services.previewResults(ids).then(
      (next) => setPreview(next.status === 'ready' ? { ...next, sendId: known[next.digest] ?? next.sendId } : next),
      () => setPreview({ status: 'error', error: 'failed' }),
    );
  };

  /** Nothing left: a changed pack shows its new preview, anything else the card's message (by rejecting). */
  async function refuse(reason: ResultsError): Promise<false> {
    setError(reason);
    if (reason !== 'changed') throw new Error(reason);
    await load(unconfirmed);
    return false;
  }

  return {
    ...rows,
    open,
    onOpenChange(next) {
      setOpen(next);
      clearErrors();
      setError(null);
      setCopied(null);
      setUnconfirmed({});
      if (next) void load({});
    },
    preview,
    error,
    unconfirmed: Object.keys(unconfirmed).length > 0,
    copied,
    async onConfirm() {
      setError(null);
      setCopied(null);
      if (preview.status !== 'ready') return false;
      const { digest, sendId } = preview;
      if (!links?.outbound) {
        const answer = services.copyResults({ ...ids, digest });
        const text = answer.then((r) => (r.status === 'copied' ? r.text : Promise.reject(new Error(r.error))));
        const written = await services.copyWhenReady(text).then(
          () => true,
          () => false,
        );
        const result = await answer;
        if (result.status === 'error') return refuse(result.error);
        setCopied(written ? 'copied' : 'failed');
        // Ready again: the report may be copied a second time.
        return false;
      }
      const recipients = valid();
      if (!recipients) return false;
      const result = await services.sendResults({ ...ids, digest, sendId, recipients }).catch((thrown: unknown) => ({
        status: 'error' as const,
        // A 403 is an answer: nothing was sent. Anything else thrown is no answer, and the emails may have gone.
        error: saveFailure(thrown) === 'saveForbidden' ? ('failed' as const) : ('unconfirmed' as const),
      }));
      if (result.status === 'error') {
        if (result.error === 'unconfirmed') {
          setUnconfirmed({ ...unconfirmed, [digest]: sendId });
          router.refresh();
        }
        return refuse(result.error);
      }
      setOpen(false);
      setUnconfirmed({});
      reset();
      router.refresh();
      return true;
    },
  };
}
