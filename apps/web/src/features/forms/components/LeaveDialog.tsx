'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogFooter } from '@credalent/ui';
import { useRef } from 'react';

/** "Leave without saving?": its own view, so its one primary (Keep editing, which takes the focus) is not the page's. */
export function LeaveDialog({
  open,
  onKeepEditing,
  onDiscard,
}: {
  open: boolean;
  onKeepEditing: () => void;
  onDiscard: () => void;
}) {
  const t = useTranslations('forms.leave');
  const keep = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onKeepEditing()}
      title={t('title')}
      description={t('body')}
      closeLabel={t('close')}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        keep.current?.focus();
      }}
    >
      <DialogFooter
        secondary={<Button onClick={onDiscard}>{t('discard')}</Button>}
        main={
          <Button ref={keep} variant="primary" onClick={onKeepEditing}>
            {t('keepEditing')}
          </Button>
        }
      />
    </Dialog>
  );
}
