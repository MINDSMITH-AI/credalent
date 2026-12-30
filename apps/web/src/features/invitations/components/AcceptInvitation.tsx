'use client';

// AIV-P2-023: the page where a person accepts or declines an invitation to a job. No artboard draws it; it follows the
// choose-a-time page (heading, lead, one card, an outcome line). Deviation: nobody is named.
import { useTranslations } from '@credalent/i18n/react';
import { ButtonRow, Button, Card, Checkbox } from '@credalent/ui';
import { useId } from 'react';
import type { AcceptModel } from '../domain/invitation.ts';
import { portalTitle } from '@/features/evidence-portal/domain/portal.ts';

const lead = 'max-w-[62ch] text-lead leading-6 text-text-2';

export function AcceptInvitation({ model }: { model: AcceptModel }) {
  const t = useTranslations('jobInvite');
  const errorId = useId();
  const { view } = model;
  if (view.status !== 'open')
    return (
      <>
        <h1 className={portalTitle}>{t('pageTitle')}</h1>
        <output className={`block ${lead}`}>{t(view.status)}</output>
      </>
    );
  const values = { workspace: view.workspaceName, jobTitle: view.jobTitle };
  return (
    <>
      <div className="flex flex-col gap-3">
        <h1 className={portalTitle}>{t('heading', values)}</h1>
        <p className={lead}>{t('lead', values)}</p>
      </div>
      <form
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          model.onAccept();
        }}
      >
        <Card>
          <Checkbox
            label={t('consent', values)}
            checked={model.consent}
            disabled={model.pending}
            aria-invalid={model.missing}
            aria-describedby={errorId}
            onChange={(event) => model.onConsent(event.target.checked)}
          />
        </Card>
        {/* Mounted empty, so a message that appears is announced. */}
        <p id={errorId} role="alert" className="text-meta font-bold text-err-text empty:hidden">
          {model.missing ? t('consentMissing') : model.failed ? t('failed') : null}
        </p>
        <ButtonRow
          cancel={
            <Button disabled={model.pending} onClick={model.onDecline}>
              {t('decline')}
            </Button>
          }
          main={
            <Button type="submit" variant="primary" aria-busy={model.pending || undefined}>
              {model.pending ? t('working') : t('accept')}
            </Button>
          }
        />
      </form>
    </>
  );
}
