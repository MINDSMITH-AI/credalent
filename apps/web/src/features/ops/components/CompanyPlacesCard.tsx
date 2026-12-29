'use client';

import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Field, Note, PreviewConfirmCard, Textarea } from '@credalent/ui';
import { Minus, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PlacesCardView, PlacesPreview } from '../domain/company.ts';

/*
 * "Places" beside a company's people, from docs/01-design/artboards/A-WorkspacePeople.dc.html (2.3, AIV-P2-205).
 * Deviations:
 * - The two steps are drawn as minus and plus icons, not the characters; their names are the artboard's.
 * - "One place less" never goes below the places the company has (the artboard stops at the places in use): fewer
 *   places is a change of subscription, the Owner's on the workspace's page (ADR-029 point 6).
 * - A reason is asked for once the number changed, and "Save 12 places" opens the shared preview card with the places
 *   before and after (and the next invoice's amounts for a role that sees prices) before anything is given: the ticket
 *   asks for a preview and a reason, the artboard saves at once.
 * - An operator Admin's save reads "A second person must agree." in place of "Saved." (ADR-029 point 8), and while
 *   their request waits the card shows it in place of the number to choose: one request per company at a time.
 * - "Saved." names no person ("Its owner is told by email."), and says the owner is told only where an email is sent.
 * - "Not available for this workspace." (the ticket) where there is no running subscription or the pilot runs, and the
 *   refusal lines; the artboard draws neither.
 */

// shortcut: English only, as the other money on screen; use the viewer's locale when Arabic ships.
const money = (m: NonNullable<PlacesPreview['amounts']>['next']) => formatMoney(m, defaultLocale);
const bold = (chunks: ReactNode) => <b className="font-display text-section text-text">{chunks}</b>;
const noop = () => {};

export function CompanyPlacesCard(view: PlacesCardView) {
  const t = useTranslations('ops.companyPeople.places');
  const { places, members, preview, error } = view;
  if (!places)
    return (
      <Card title={t('title')} level={2}>
        <p className="text-body text-text-2">{t('unavailable')}</p>
      </Card>
    );
  // An Admin's request already waits: one at a time per company, so it is shown in place of the number to choose.
  if (!places.alone && places.waiting !== null)
    return (
      <Card title={t('title')} level={2} contentClassName="flex flex-col gap-3.5">
        <p className="text-body text-text">{t.rich('used', { used: places.used, places: places.places, b: bold })}</p>
        <Note as="output" lead={t('waitingLead')}>
          {t('waitingFor', { count: places.waiting })}
        </Note>
      </Card>
    );
  const changed = members !== places.places;
  const refusal = error && error !== 'reason_required' ? error : null;
  return (
    <Card title={t('title')} level={2} contentClassName="flex flex-col gap-3.5">
      <p className="text-body text-text">{t.rich('used', { used: places.used, places: places.places, b: bold })}</p>
      <div className="flex items-center justify-between gap-3 text-body text-text">
        <span id="places-can-have">{t('canHave')}</span>
        <span className="flex items-center gap-2">
          <Button aria-label={t('less')} disabled={!changed} onClick={view.onLess}>
            <Minus aria-hidden="true" className="size-4" />
          </Button>
          <output aria-labelledby="places-can-have" className="min-w-7 text-center text-section font-bold">
            {members}
          </output>
          <Button aria-label={t('more')} onClick={view.onMore}>
            <Plus aria-hidden="true" className="size-4" />
          </Button>
        </span>
      </div>
      {changed && (
        <>
          <Field
            label={t('reason')}
            help={t('reasonHelp')}
            {...(error === 'reason_required' && { error: t('errors.reason_required') })}
          >
            {(control) => (
              <Textarea {...control} rows={2} value={view.reason} onChange={(e) => view.onReason(e.target.value)} />
            )}
          </Field>
          <Button variant="primary" disabled={view.pending} onClick={view.onSave}>
            {view.pending ? t('reading') : t('save', { count: members })}
          </Button>
        </>
      )}
      {refusal && (
        <p role="alert" className="text-body text-err-text">
          {t(t.has(`errors.${refusal as 'changed'}`) ? `errors.${refusal as 'changed'}` : 'errors.failed')}
        </p>
      )}
      {view.done === 'given' && (
        <Note as="output" tone="ok" lead={t('saved')}>
          {places.tells ? t('ownerTold') : t('ownerNotTold')}
        </Note>
      )}
      {view.done === 'waiting' && (
        <Note as="output" lead={t('waitingLead')}>
          {t('waiting')}
        </Note>
      )}
      <PreviewConfirmCard
        title={preview ? t('previewTitle', { count: preview.to }) : ''}
        open={preview !== null}
        onOpenChange={(next) => !next && view.onClosePreview()}
        closeLabel={t('close')}
        confirmLabel={places.alone ? t('confirm', { count: preview?.to ?? 0 }) : t('ask')}
        pendingLabel={t('saving')}
        cancelLabel={t('cancel')}
        errorMessage={t('errors.failed')}
        consequence={places.alone ? (places.tells ? t('consequenceTold') : t('consequence')) : t('consequenceAsk')}
        onConfirm={view.onConfirm}
        onCancel={noop}
      >
        {preview && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-text-2">{t('preview.places')}</dt>
            <dd>{t('preview.fromTo', { from: preview.from, to: preview.to })}</dd>
            <dt className="text-text-2">{t('preview.used')}</dt>
            <dd>{preview.used}</dd>
            {preview.amounts && (
              <>
                <dt className="text-text-2">
                  {t('preview.nextInvoice', { date: new Date(`${preview.amounts.renewsOn}T00:00:00Z`) })}
                </dt>
                <dd>
                  {t('preview.amounts', {
                    current: money(preview.amounts.currentNext),
                    next: money(preview.amounts.next),
                  })}
                </dd>
              </>
            )}
            <dt className="text-text-2">{t('reason')}</dt>
            <dd>{view.reason}</dd>
          </dl>
        )}
      </PreviewConfirmCard>
    </Card>
  );
}
