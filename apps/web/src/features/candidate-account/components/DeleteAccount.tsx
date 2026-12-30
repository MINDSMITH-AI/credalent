import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Dialog, DialogFooter, Input, Label } from '@credalent/ui';
import { useId } from 'react';
import type { DeleteAccountModel } from '../domain/deleteAccount.ts';

// AIV-P3-014: "Delete my account and data", under My applications. No artboard draws it (CDash has no settings): a
// level-2 card like the list's, with a secondary trigger; the shared Dialog asks for the email, with Cancel and the
// dialog's one primary button.

export function DeleteAccount({ model }: { model: DeleteAccountModel }) {
  const t = useTranslations('candidate.deleteAccount');
  const id = useId();
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col items-start gap-3">
      <p className="max-w-[62ch] text-meta text-text-2">{t('body')}</p>
      <Dialog
        open={model.open}
        onOpenChange={model.onOpenChange}
        title={t('dialogTitle')}
        description={t('dialogBody')}
        closeLabel={t('close')}
        closeDisabled={model.pending}
        trigger={<Button>{t('open')}</Button>}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            model.onSubmit();
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-email`}>{t('emailLabel')}</Label>
            <Input
              id={`${id}-email`}
              type="email"
              required
              autoComplete="email"
              value={model.email}
              aria-invalid={model.error === 'mismatch' || undefined}
              aria-describedby={model.error ? `${id}-error` : undefined}
              onChange={(event) => model.onEmail(event.target.value)}
            />
          </div>
          <DialogFooter
            cancel={
              <Button type="button" onClick={() => model.onOpenChange(false)} disabled={model.pending}>
                {t('cancel')}
              </Button>
            }
            main={
              <Button type="submit" variant="primary" aria-busy={model.pending || undefined}>
                {model.pending ? t('deleting') : t('confirm')}
              </Button>
            }
          >
            {model.error && (
              <p id={`${id}-error`} role="alert" className="w-full text-meta font-bold text-err-text">
                {t(model.error)}
              </p>
            )}
          </DialogFooter>
        </form>
      </Dialog>
    </Card>
  );
}
