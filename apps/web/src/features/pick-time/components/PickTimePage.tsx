'use client';

// AIV-P1-312: the candidate chooses one of the offered interview times. No artboard draws it; it follows the upload page
// (Portal.dc.html), whose frame the page puts around it: heading, lead, one card, note, 48 px primary button and "done" state.
// Deviations: no name in the heading (the page names nobody), and a time that is gone stays listed, greyed and said in
// words, so the candidate sees that it was offered.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, RadioGroup, SuccessBanner } from '@credalent/ui';
import { useId } from 'react';
import type { PickModel } from '../domain/pickTime.ts';

const heading = 'font-display text-[clamp(28px,4vw,36px)] leading-[1.15] font-bold tracking-[-0.02em] text-balance';
const lead = 'max-w-[62ch] text-[16px] leading-6 text-text-2';

/** A link that is not open, or too many tries: no name of anyone or of the job. */
export function PickClosed({ reason }: { reason: 'gone' | 'limited' }) {
  const t = useTranslations('pickTime');
  return (
    <>
      <h1 className={heading}>{t('pageTitle')}</h1>
      <p className={lead}>{t(reason)}</p>
    </>
  );
}

export function PickTimePage({ model }: { model: PickModel }) {
  const t = useTranslations('pickTime');
  const zone = zoneLabel(useTimeZone());
  const errorId = useId();
  const { page, result } = model;
  if (result?.status === 'gone') return <PickClosed reason="gone" />;
  const booked = result?.status === 'booked' ? new Date(result.at) : null;
  const open = !booked && page.times.some((time) => !time.gone);
  const problem = model.missing ? 'choose' : result && result.status !== 'booked' ? result.status : null;
  return (
    <>
      <div className="flex flex-col gap-2.5">
        <h1 className={heading}>{t('heading')}</h1>
        <p className={lead}>
          {t('lead', {
            round: page.roundName ?? t('roundNumber', { n: page.round }),
            jobTitle: page.jobTitle,
            zone,
            minutes: page.minutes,
          })}
        </p>
      </div>
      {open && (
        <form
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            model.onBook();
          }}
        >
          <div className="rounded-card border border-border bg-surface p-6 shadow-1">
            <RadioGroup
              legend={t('legend')}
              value={model.chosen}
              onValueChange={model.onChoose}
              disabled={model.pending}
              aria-invalid={problem !== null}
              aria-describedby={errorId}
              options={page.times.map(({ at, gone }) => ({
                value: at,
                disabled: gone,
                label: (
                  <span className="flex flex-wrap gap-x-2 tabular-nums">
                    {t('time', { at: new Date(at), zone })}
                    {gone && <span>{t('timeGone')}</span>}
                  </span>
                ),
              }))}
            />
          </div>
          <p className="rounded-[10px] border border-border bg-surface-subtle px-3.5 py-3 text-meta text-text-2">
            {t('note')}
          </p>
          {/* Mounted empty, so a message that appears is announced. */}
          <p id={errorId} role="alert" className="text-meta font-semibold text-err-text empty:hidden">
            {problem && t(problem)}
          </p>
          <Button
            type="submit"
            variant="primary"
            size="large"
            className="self-start"
            aria-busy={model.pending || undefined}
          >
            {model.pending ? t('booking') : t('book')}
          </Button>
        </form>
      )}
      <SuccessBanner>{booked && t('booked', { at: booked, zone })}</SuccessBanner>
      {booked && <p className={lead}>{t('bookedNext')}</p>}
      {!booked && !open && <output className="block text-[16px] leading-6">{t('allGone')}</output>}
    </>
  );
}
