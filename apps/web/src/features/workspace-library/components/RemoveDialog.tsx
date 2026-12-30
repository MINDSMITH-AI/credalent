'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogFooter, onePress } from '@credalent/ui';
import type { RemoveView } from '../domain/policy.ts';

/** "Remove X?": a destructive action asks a second time (DESIGN.md Forms); a rule that refuses it says why. */
export function RemoveDialog({ view }: { view: RemoveView }) {
  const { target, error, pending, onCancel } = view;
  const t = useTranslations('workspaceLibrary.remove');
  const tc = useTranslations('workspaceLibrary.close');
  return (
    <Dialog
      open={target !== null}
      onOpenChange={(open) => !open && onCancel()}
      title={t('title', { name: target?.name ?? '' })}
      description={t(target?.kind === 'template' ? 'templateLead' : 'definitionLead')}
      closeLabel={tc('label')}
      closeDisabled={pending}
    >
      <DialogFooter
        cancel={<Button onClick={onCancel}>{t('cancel')}</Button>}
        main={
          <Button variant="destructive" disabled={pending} {...onePress(() => void view.onConfirm())}>
            {pending ? t('removing') : t('confirm')}
          </Button>
        }
      >
        {error && (
          <p role="alert" className="w-full text-body font-bold text-err-text">
            {t(`errors.${error}` as 'errors.failed')}
          </p>
        )}
      </DialogFooter>
    </Dialog>
  );
}
