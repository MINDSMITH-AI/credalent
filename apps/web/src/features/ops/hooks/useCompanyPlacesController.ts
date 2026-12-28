import { useRef, useState } from 'react';
import { usePending } from '@/features/pending/index.ts';
import {
  MAX_PLACES,
  reasonReady,
  type CompanyPlaces,
  type PlacesCardView,
  type PlacesPreview,
} from '../domain/company.ts';
import { givePlacesAction, previewPlacesAction } from '../services/company.ts';

/**
 * The Places card of a company's people page (AIV-P2-205): the number chosen, the reason, and the preview read from the
 * server before anything is given. The request's key is made when the preview opens and kept for its confirm, so a
 * confirm sent twice gives the places once. The action reads the page again, so the card shows the new places.
 */
export function useCompanyPlacesController(
  workspaceId: string,
  places: CompanyPlaces | null,
  send = { preview: previewPlacesAction, give: givePlacesAction },
): PlacesCardView {
  const has = places?.places ?? 0;
  const [chosen, setChosen] = useState(has);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<PlacesPreview | null>(null);
  const [error, setError] = useState<PlacesCardView['error']>(null);
  const [done, setDone] = useState<PlacesCardView['done']>(null);
  const [pending, run] = usePending();
  const key = useRef('');
  // Never below what the company has now, also once the page was read again with more.
  const members = Math.max(chosen, has);
  const step = (by: number) => {
    setChosen(Math.min(MAX_PLACES, Math.max(has, members + by)));
    setDone(null);
    setError(null);
  };
  return {
    places,
    members,
    onLess: () => step(-1),
    onMore: () => step(1),
    reason,
    onReason: setReason,
    pending,
    onSave: () =>
      void run(async () => {
        setDone(null);
        if (!reasonReady(reason)) return setError('reason_required');
        const result = await send
          .preview({ workspaceId, members })
          .catch(() => ({ ok: false, error: 'failed' }) as const);
        setError(result.ok ? null : result.error);
        if (!result.ok) return;
        key.current = crypto.randomUUID();
        setPreview(result.value);
      }),
    preview,
    onClosePreview: () => setPreview(null),
    onConfirm: async () => {
      if (!preview) return false;
      const result = await send
        .give({ workspaceId, members: preview.to, requestKey: key.current, basedOn: preview.basedOn, reason })
        .catch(() => ({ ok: false, error: 'failed' }) as const);
      setPreview(null);
      if (!result.ok) {
        setError(result.error);
        return false;
      }
      setError(null);
      setDone(result.value);
      setReason('');
      // Asked of a second person: nothing changed, so the number goes back to what the company has.
      if (result.value === 'waiting') setChosen(has);
      return true;
    },
    error,
    done,
  };
}
