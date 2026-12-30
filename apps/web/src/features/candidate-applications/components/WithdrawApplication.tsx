import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogFooter, onePress } from '@credalent/ui';
import type { WithdrawModel } from '../domain/withdraw.ts';

// AIV-P3-014: "Withdraw application" on a row of My applications. The CDash artboard draws no such control; it is the
// shared Dialog with a secondary trigger, Cancel, and Withdraw as the dialog's one primary button.

export function WithdrawApplication({ id, title, model }: { id: string; title: string; model: WithdrawModel }) {
  const t = useTranslations('candidate.myApplications');
  return (
    <Dialog
      open={model.openId === id}
      onOpenChange={(open) => model.onOpenChange(id, open)}
      title={t('withdrawTitle', { title })}
      description={t('withdrawBody')}
      closeLabel={t('close')}
      closeDisabled={model.pending}
      // The visible words lead the name, so voice users can say what they see (WCAG 2.5.3).
      trigger={<Button aria-label={t('withdrawFor', { title })}>{t('withdraw')}</Button>}
    >
      <DialogFooter
        cancel={
          <Button type="button" {...onePress(() => model.onOpenChange(id, false))} disabled={model.pending}>
            {t('cancel')}
          </Button>
        }
        main={
          <Button type="button" variant="primary" {...onePress(model.onConfirm)} aria-busy={model.pending || undefined}>
            {model.pending ? t('withdrawing') : t('withdrawConfirm')}
          </Button>
        }
      >
        {model.failed && (
          <p role="alert" className="w-full text-meta font-bold text-err-text">
            {t('withdrawFailed')}
          </p>
        )}
      </DialogFooter>
    </Dialog>
  );
}
