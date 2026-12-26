'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, Note, PreviewConfirmCard } from '@credalent/ui';
import type { AccessRequestView, AccessStep, AccessStepController } from '../domain/supportAccess.ts';

// The admin's side of support access (AIV-P5-060, ADR-030): 10.5 R-Ticket's card, also on Settings, Support access.
// Deviations from the board: "Approve for 24 hours" and "Refuse" for "Allow" and "Not now" (not now would read as
// later), and "End access now" for "Stop now", as the ticket words them; no pronoun for the operator; no "Change"
// after a refusal (support asks again); it says plainly that the read-only view is not built yet.

export function SupportAccessCard({ request, view }: { request: AccessRequestView; view: AccessStepController }) {
  const t = useTranslations('settings.supportAccess');
  const zone = zoneLabel(useTimeZone());
  const { status, workspace, reason, requestedAt, until, wouldEnd } = request;
  const who = request.who ?? t('someone');
  const preview = (step: AccessStep, variant: 'primary' | 'secondary', body: string) => (
    <PreviewConfirmCard
      title={t(`${step}.title`)}
      trigger={<Button variant={variant}>{t(`${step}.open`)}</Button>}
      open={view.open === step}
      onOpenChange={(open) => view.onOpenChange(open ? step : null)}
      closeLabel={t('close')}
      confirmLabel={t(`${step}.confirm`)}
      pendingLabel={t('pending')}
      cancelLabel={t('cancel')}
      errorMessage={t('failed')}
      onConfirm={() => view.onConfirm(step)}
      onCancel={() => {}}
    >
      <p>{body}</p>
    </PreviewConfirmCard>
  );
  if (status === 'requested')
    return (
      <Card as="section" level={2} title={t('asks', { who })} contentClassName="flex flex-col items-start gap-3">
        <p className="text-body text-text">{t('canLook')}</p>
        <p className="text-meta text-text-2">{t('askedAt', { at: requestedAt, zone })}</p>
        <p className="text-body wrap-anywhere whitespace-pre-wrap text-text">{t('reason', { reason })}</p>
        <div className="flex flex-wrap gap-2">
          {preview('approve', 'primary', t('approve.body', { workspace, until: wouldEnd, zone }))}
          {preview('refuse', 'secondary', t('refuse.body', { workspace }))}
        </div>
      </Card>
    );
  if (status === 'approved')
    return (
      <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col items-start gap-3">
        <Note tone="ok" lead={t('allowed')}>
          {t('allowedUntil', { who, until, zone })}
        </Note>
        <p className="text-meta text-text-2">{t('reason', { reason })}</p>
        {preview('end', 'secondary', t('end.body', { workspace }))}
      </Card>
    );
  return (
    <Card as="section" level={2} title={t('title')}>
      <p className="text-body text-text-2">{t(`over.${status}`)}</p>
    </Card>
  );
}
