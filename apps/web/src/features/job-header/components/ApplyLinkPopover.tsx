'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Checkbox, IconButton, Input, Label, Popover } from '@credalent/ui';
import { AlertTriangle, Copy, Link2 } from 'lucide-react';
import { useId } from 'react';
import type { ApplyLinkView, Listing } from '../domain/applyLink.ts';
import { ApplicationDaysFields } from './ApplicationDaysFields.tsx';

const Problem = ({ id, children }: { id?: string; children: string }) => (
  <p id={id} role="alert" className="flex items-start gap-1.5 text-meta text-err-text">
    <AlertTriangle className="mt-0.5 size-4 flex-none" aria-hidden="true" />
    {children}
  </p>
);

/**
 * The job header's one apply-link icon (AIV-P1-669, owner, 18 Dec 2026), replacing "Publish": a popover with the job's
 * public apply address and one copy button, the days applications open and close, and "Hide from candidates". A closed
 * job shows its link struck out and nothing to change. `url` is null while pilot mode keeps the candidate site closed.
 * Deviation: no artboard draws it.
 */
export function ApplyLinkPopover({
  view,
  url,
  closed,
  listing,
}: {
  view: ApplyLinkView;
  url: string | null;
  closed: boolean;
  listing: Listing;
}) {
  const t = useTranslations('jobHeader.applyLink');
  const tDays = useTranslations('applicationDates');
  const tForm = useTranslations('forms');
  const ids = useId();
  const daysError = `${ids}-days`;
  return (
    <Popover
      label={t('title')}
      trigger={<IconButton variant="secondary" label={t('open')} icon={<Link2 className="size-4" />} />}
    >
      {url ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-url`}>{t('link')}</Label>
          <div className="flex items-center gap-2">
            <Input
              id={`${ids}-url`}
              readOnly
              value={url}
              onFocus={(event) => event.currentTarget.select()}
              className={closed ? 'line-through' : undefined}
            />
            <IconButton label={t('copy')} icon={<Copy className="size-4" />} onClick={() => void view.onCopy()} />
          </div>
          <output className={view.copied === false ? undefined : 'sr-only'}>
            {view.copied === true && t('copied')}
            {view.copied === false && <Problem>{t('copyFailed')}</Problem>}
          </output>
          {closed && <p className="text-meta text-text-2">{t('closed')}</p>}
        </div>
      ) : (
        <p className="text-body text-text-2">{t('pilot')}</p>
      )}
      {!closed && (
        <>
          {url && <p className="text-meta text-text-2">{t(`listing.${listing}`)}</p>}
          <div className="flex flex-col gap-3">
            <ApplicationDaysFields
              openOn={view.days.applicationsOpenOn}
              closeOn={view.days.applicationsCloseOn}
              onChange={view.onDay}
              invalid={view.daysFailed === 'daysOrder'}
              errorId={daysError}
            />
            {view.daysFailed && (
              <Problem id={daysError}>
                {view.daysFailed === 'daysOrder' ? tDays('orderError') : t('daysFailed')}
              </Problem>
            )}
            <Button
              variant="secondary"
              className="self-start"
              disabled={view.savingDays}
              onClick={() => void view.onSaveDays()}
            >
              {view.savingDays ? t('savingDays') : tForm('save')}
            </Button>
          </div>
          <div className="flex flex-col gap-1">
            <Checkbox
              role="switch"
              label={t('hide')}
              checked={view.hidden}
              aria-checked={view.hidden}
              aria-describedby={`${ids}-hide`}
              onChange={(event) => void view.onHiddenChange(event.target.checked)}
            />
            <p id={`${ids}-hide`} className="text-meta text-text-2">
              {t('hideNote')}
            </p>
            {view.hiddenFailed && (
              <Problem>{view.hiddenFailed === 'namesClient' ? t('hideNamesClient') : t('hideFailed')}</Problem>
            )}
          </div>
        </>
      )}
    </Popover>
  );
}
