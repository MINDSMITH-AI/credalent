import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, PageHeader } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ConfirmIdentityModel } from '../domain/privacyRequest.ts';

// The identity check of an export or correct request (AIV-P5-061): one button, so a mail scanner that opens the link uses
// nothing up. No artboard draws it; it follows the candidate site's small cards.

export function ConfirmIdentity({
  kind,
  model,
}: {
  kind?: 'export' | 'correct' | undefined;
  model: ConfirmIdentityModel;
}) {
  const t = useTranslations('candidate.identityCheck');
  return (
    <>
      <PageHeader title={t('title')} />
      <Card contentClassName="flex flex-col items-start gap-3">
        {model.state === 'ready' || model.state === 'failed' || model.state === 'limited' ? (
          <>
            {kind && <p className="max-w-[62ch] text-body text-text">{t(`asked.${kind}`)}</p>}
            {model.state !== 'ready' && (
              <p role="alert" className="text-body font-bold text-err-text">
                {t(model.state)}
              </p>
            )}
            <Button type="button" variant="primary" onClick={model.onConfirm} aria-busy={model.pending || undefined}>
              {t('confirm')}
            </Button>
          </>
        ) : (
          <output className="block max-w-[62ch] text-body text-text">{t(model.state)}</output>
        )}
        <Link href={'/candidates/me' as Route} className="text-body font-bold text-action-text underline">
          {t('back')}
        </Link>
      </Card>
    </>
  );
}
