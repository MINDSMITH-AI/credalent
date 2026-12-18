import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, SparkleIcon } from '@credalent/ui';
import type { CalibrateCard } from '../domain/calibrate.ts';
import type { DraftView } from '../domain/draft.ts';
import { DraftPreview } from './DraftPreview.tsx';

/**
 * "Calibrate with AI" on the Ranking page (owner, 19 Dec 2026): the Calibrate step left the step bar, so the ranking
 * calibrates itself in one step: draft, review in the shared preview-confirm card, "Confirm all". Always secondary: the
 * page keeps its one primary button (DESIGN.md).
 */
export function CalibrateWithAi({ six, draft }: { six: readonly CalibrateCard[]; draft: DraftView }) {
  const t = useTranslations('calibrate');
  if (draft.status === 'open')
    return (
      <Card as="section" flush aria-label={t('ai')} className="pt-5">
        <DraftPreview
          six={six}
          cards={draft.cards}
          confirmable={draft.confirmable}
          onConfirm={draft.onConfirm}
          onDiscard={draft.onDiscard}
          onEdit={draft.onEdit}
          onLeaveOut={draft.onLeaveOut}
          onChoose={draft.onChoose}
          onReason={draft.onReason}
        />
      </Card>
    );
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      {draft.status === 'failed' && (
        <p role="alert" className="text-body text-err-text">
          {t('aiFailed')}
        </p>
      )}
      <Button variant="secondary" aria-busy={draft.status === 'drafting' || undefined} onClick={draft.onDraft}>
        <SparkleIcon />
        {draft.status === 'drafting' ? t('aiPending') : t('ai')}
      </Button>
    </div>
  );
}
