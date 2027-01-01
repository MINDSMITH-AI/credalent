import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Dialog, DialogFooter } from '@credalent/ui';
import Link from 'next/link';
import { PLUS_CHECKOUT, PLUS_ON_SALE } from '../domain/checkout.ts';
import type { ManagePlusModel, MyPlan } from '../domain/plan.ts';

/** What a candidate can do about their Plus now (AIV-P4-006): cancel it, resume it, pay for it or start it again. */
export function ManagePlus({
  plan: { state, until, paid },
  model,
  variant = 'primary',
}: {
  plan: MyPlan;
  model: ManagePlusModel;
  /** Secondary on My applications, whose one primary button is its own. */
  variant?: 'primary' | 'secondary';
}) {
  const t = useTranslations('candidate.plus.manage');
  const failure = (what: 'cancel' | 'resume') =>
    model.failed === what && (
      <p role="alert" className="w-full text-meta font-bold text-err-text">
        {t(`${what}Failed`)}
      </p>
    );
  return (
    <>
      {state === 'past_due' && (
        <Link href={PLUS_CHECKOUT} className={buttonClassName(variant)}>
          {t('payUnpaid')}
        </Link>
      )}
      {PLUS_ON_SALE && (state === 'ended' || state === 'pending') && (
        <Link href={PLUS_CHECKOUT} className={buttonClassName(variant)}>
          {t('start')}
        </Link>
      )}
      {state === 'ending' && paid && (
        <>
          <Button variant={variant} onClick={model.onResume} disabled={model.pending}>
            {model.pending ? t('resuming') : t('resume')}
          </Button>
          {failure('resume')}
        </>
      )}
      {(state === 'renews' || state === 'past_due') && (
        <Dialog
          open={model.open}
          onOpenChange={model.onOpenChange}
          title={t('dialogTitle')}
          description={state === 'renews' ? t('keepUntil', { until }) : t('endsNow')}
          closeLabel={t('close')}
          closeDisabled={model.pending}
          trigger={<Button>{t('cancel')}</Button>}
        >
          <ul className="flex list-disc flex-col gap-1 ps-5">
            <li>{t('keepApplications')}</li>
            <li>{t('loseTools')}</li>
            {state === 'renews' && <li>{t('alreadyStarted')}</li>}
          </ul>
          <DialogFooter
            cancel={
              <Button onClick={() => model.onOpenChange(false)} disabled={model.pending}>
                {t('keep')}
              </Button>
            }
            main={
              <Button variant="primary" onClick={model.onCancel} aria-busy={model.pending || undefined}>
                {model.pending ? t('cancelling') : t('cancel')}
              </Button>
            }
          >
            {failure('cancel')}
          </DialogFooter>
        </Dialog>
      )}
    </>
  );
}
