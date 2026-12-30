'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, Note, PreviewConfirmCard } from '@credalent/ui';
import type { AccessRequestView, AccessStep, AccessStepController } from '../domain/supportAccess.ts';

// The admin's side of support access (AIV-P5-060, ADR-030): 10.5 R-Ticket's card, also on Settings, Support access.
// Deviations from the board: "Approve for 24 hours" and "Refuse" for "Allow" and "Not now" (not now would read as
// later), and "End access now" for "Stop now", as the ticket words them; the heading names "{who} from Credalent
// support" and "24 hours", with no pronoun for the operator; "They could look, not change. They never see candidates,
// CVs or scores" for the board's reason-specific sentence, the reason shown under it with the time it was asked; "may
// look until" for "Allowed until"; a preview before each answer; "Refuse" before "Approve", the dismissive answer first
// (AIV-P2-248); after a refusal no "Change" and no "carries on without it" (support asks again); ended and lapsed
// states, and the card on Settings, which no board draws; it says plainly that an admin who is also on Credalent's team
// is told another admin must answer.

export function SupportAccessCard({ request, view }: { request: AccessRequestView; view: AccessStepController }) {
  const t = useTranslations('settings.supportAccess');
  const zone = zoneLabel(useTimeZone());
  const { status, workspace, reason, requestedAt, until, operatorSelf } = request;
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
        {operatorSelf ? (
          <Note tone="warn" lead={t('title')}>
            {t('anotherAdmin')}
          </Note>
        ) : (
          <div className="flex flex-wrap gap-2">
            {preview('refuse', 'secondary', t('refuse.body', { workspace }))}
            {preview('approve', 'primary', t('approve.body', { workspace, until: view.wouldEnd, zone }))}
          </div>
        )}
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
