'use client';

// AIV-P2-090: the page behind "Ask us to delete your data" in a candidate's email. No artboard draws it; it follows the
// upload portal's public page (Portal.dc.html), whose frame the route puts around it: one heading, one paragraph and one primary button.
// AIV-P1-408: opening it emails a code to the address on file; the code field and button record the request once.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Input, Label, SuccessBanner } from '@credalent/ui';
import type { DeleteDataModel } from '../domain/deleteData.ts';
import { portalTitle } from '@/features/evidence-portal/domain/portal.ts';

/** A link that is malformed or changed: nothing is recorded, and nothing says whose it was. */
export function DeleteLinkInvalid() {
  const t = useTranslations('deleteData');
  return (
    <>
      <h1 className={portalTitle}>{t('title')}</h1>
      <p role="alert" className="max-w-[62ch] text-lead leading-6 text-text-2">
        {t('invalid')}
      </p>
    </>
  );
}

export function DeleteDataPage({ model }: { model: DeleteDataModel }) {
  const t = useTranslations('deleteData');
  const done = model.result === 'recorded' || model.result === 'already' || model.opened === 'already';
  const alert = model.result && !done ? model.result : model.opened === 'sent' ? null : model.opened;
  // A locked, expired or no longer valid code cannot be retried here: opening the link again sends a new one.
  const canEnter =
    !done && model.opened === 'sent' && !['locked', 'codeExpired', 'invalid'].includes(model.result ?? '');
  return (
    <>
      <h1 className={portalTitle}>{t('title')}</h1>
      <p className="max-w-[62ch] text-lead leading-6 text-text-2">{t('body')}</p>
      <SuccessBanner>{done && t(model.result === 'recorded' ? 'recorded' : 'already')}</SuccessBanner>
      {alert && !done && (
        <p role="alert" className="max-w-[62ch] text-meta font-bold text-err-text">
          {t(alert)}
        </p>
      )}
      {canEnter && (
        <form
          className="flex max-w-[62ch] flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            model.onSubmit();
          }}
        >
          <p className="text-lead leading-6 font-bold">{t('codeSent')}</p>
          <p className="text-meta text-text-2">{t('codeHint')}</p>
          <Label htmlFor="delete-code">{t('codeLabel')}</Label>
          <Input
            id="delete-code"
            className="max-w-[12rem]"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            value={model.code}
            aria-invalid={model.result === 'wrong' || undefined}
            onChange={(event) => model.onCode(event.target.value)}
          />
          <Button
            type="submit"
            variant="primary"
            size="large"
            className="self-start"
            aria-busy={model.pending || undefined}
          >
            {model.pending ? t('asking') : t('ask')}
          </Button>
        </form>
      )}
    </>
  );
}
