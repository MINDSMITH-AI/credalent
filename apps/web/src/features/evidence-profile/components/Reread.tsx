'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PreviewConfirmCard } from '@credalent/ui';
import type { RereadState, RereadView } from '../domain/reread.ts';

// AIV-P1-703 deviation: no artboard draws the re-read; it is the shared preview-confirm card, opened from the ranking
// row's menu and from the profile's CV card.
/** The preview of one CV's re-read, and what came of the last one confirmed. Nothing is asked for until Confirm. */
export function Reread({ state, name, view }: { state: RereadState; name: string; view: RereadView }) {
  const t = useTranslations('rereadCv');
  const { target } = state;
  const held = state.held ? 'yes' : 'no';
  const plan = view.planFor(target);
  const outcome = view.outcomeFor(state);
  const counts = plan && typeof plan === 'object' ? plan : null;
  const count = counts ? counts.repositories + counts.profiles + counts.links : 0;
  const said =
    outcome === null ? null : typeof outcome === 'number' ? t('queued', { count: outcome, held }) : t(outcome);
  return (
    <>
      <PreviewConfirmCard
        open={plan !== undefined}
        onOpenChange={(open) => !open && view.onClose()}
        closeLabel={t('close')}
        title={t('preview', { name })}
        consequence={t('consequence')}
        confirmLabel={t('confirm')}
        pendingLabel={t('pending')}
        confirmDisabled={plan === 'counting' || plan === 'refused' || plan === 'failed'}
        cancelLabel={t('cancel')}
        errorMessage={t('failed')}
        onConfirm={() => view.onConfirm(target)}
        onCancel={view.onClose}
      >
        <p aria-live="polite" className="text-body text-text">
          {typeof plan === 'string' ? t(plan) : counts ? t('body', { count, held }) : t('unknown', { held })}
        </p>
        {count > 0 && counts && <p className="text-meta text-text-2">{t('breakdown', counts)}</p>}
      </PreviewConfirmCard>
      {/* The ranking row clamps it, so its whole text is in `title` too. */}
      {said !== null && (
        <output title={said} className="text-meta text-text-2">
          {said}
        </output>
      )}
    </>
  );
}
