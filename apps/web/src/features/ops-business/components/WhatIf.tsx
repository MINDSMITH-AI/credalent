'use client';

// What if (A-BizWhatIf.dc.html, AIV-P2-224). Deviations: the averages come from the real book, so the result names the
// month 12 ahead (not always December) and a kind nobody pays for has no line; the three ready-made cases are stated as
// changes to today's lines; "Use as goals" saves next month's goals, after a preview with a reason. Nothing else saves.
import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, Card, Field, LineChart, Note, PreviewConfirmCard, Textarea, ValueBasis } from '@credalent/ui';
import { linesShown, PRESETS, type Line, type WhatIfProps } from '../domain/whatIf.ts';

// To the nearest AED 100, as drawn.
const money = (amountMinor: number) =>
  formatMoney({ amountMinor: Math.round(amountMinor / 10_000) * 10_000, currency: 'AED' }, defaultLocale);
const exact = (amountMinor: number) =>
  formatMoney({ amountMinor: Math.round(amountMinor), currency: 'AED' }, defaultLocale);

export function WhatIf(props: WhatIfProps) {
  const t = useTranslations('ops.business');
  const tForm = useTranslations('forms');
  const format = useFormatter();
  const { view, lines, projection, goals } = props;
  const month = (value: string, width: 'long' | 'short' = 'long') =>
    format.dateTime(new Date(`${value}-01T12:00:00Z`), { month: width, year: 'numeric' });
  const next = month(projection.months[12] as string);
  const projected = <ValueBasis basis="projection" label={t('projection')} />;
  const missing = <ValueBasis basis="not-available" label={t('notAvailable')} />;

  if (!view.companies && !view.plus)
    return (
      <Card>
        <p>{t('whatIf.nothing')}</p>
        {missing}
      </Card>
    );

  const shown = (line: Line, value: number) =>
    line === 'pr' || line === 'cg'
      ? t('whatIf.percent', { value: `${line === 'pr' && value > 0 ? '+' : ''}${format.number(value)}` })
      : format.number(value);

  const result = (label: string, value: number | null, now: number | null) => (
    <Card contentClassName="flex flex-col gap-1">
      <span className="text-label text-text-2">{label}</span>
      {value === null ? (
        missing
      ) : (
        <>
          <output className="text-stat text-text tabular-nums">{money(value)}</output>
          {projected}
        </>
      )}
      {now !== null && <span className="text-meta text-text-2">{t('whatIf.now', { amount: money(now) })}</span>}
    </Card>
  );

  const sentence =
    projection.profitMinor === null
      ? null
      : (projection.lowestMinor ?? 0) < 0
        ? t('whatIf.runsOut', { month: next })
        : projection.profitMinor > 0
          ? projection.lowestMinor === null
            ? t('whatIf.profit', { month: next })
            : t('whatIf.profitSafe', { month: next, amount: money(projection.lowestMinor) })
          : t('whatIf.loss', { month: next });

  const hasCosts = view.costsMinor !== null;
  return (
    <>
      <div className="grid items-start gap-5 xl:grid-cols-[25rem_minmax(0,1fr)]">
        <Card contentClassName="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-section text-text">{t('whatIf.choose')}</h2>
            <Button variant="secondary" onClick={props.onStartAgain}>
              {t('whatIf.startAgain')}
            </Button>
          </div>
          {linesShown(view).map((line) => (
            <div key={line} className="border-t border-border pt-3">
              <div className="flex justify-between gap-3">
                <label htmlFor={`what-if-${line}`} className="text-label font-bold text-text">
                  {t(`whatIf.lines.${line}`)}
                </label>
                <b className="tabular-nums">{shown(line, lines[line])}</b>
              </div>
              <input
                id={`what-if-${line}`}
                type="range"
                {...view.ranges[line]}
                value={lines[line]}
                aria-valuetext={shown(line, lines[line])}
                onChange={(event) => props.onLine(line, Number(event.target.value))}
                className="h-11 w-full accent-action"
              />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((name) => (
              <Button key={name} variant="secondary" onClick={() => props.onPreset(name)}>
                {t(`whatIf.presets.${name}`)}
              </Button>
            ))}
          </div>
        </Card>
        <div className="flex min-w-0 flex-col gap-5">
          <div className="grid gap-3.5 md:grid-cols-3">
            {result(t('whatIf.sales', { month: next }), projection.salesMinor, view.salesMinor)}
            {result(
              t('whatIf.profitIn', { month: next }),
              projection.profitMinor,
              view.costsMinor === null ? null : view.salesMinor - view.costsMinor,
            )}
            {result(t('whatIf.lowest'), projection.lowestMinor, view.bankMinor)}
          </div>
          {!hasCosts && <Note>{t('whatIf.noCosts')}</Note>}
          {view.bankMinor === null && <Note>{t('whatIf.noBank')}</Note>}
          <Card contentClassName="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-section text-text">{t('whatIf.chartTitle')}</h2>
              {projected}
            </div>
            <LineChart
              label={t('whatIf.chartTitle')}
              periods={projection.months.map((key) => ({ key, label: month(key, 'short') }))}
              series={[
                { name: t('whatIf.salesSeries'), tone: 'action', values: projection.sales },
                ...(hasCosts
                  ? [
                      {
                        name: t('whatIf.costsSeries'),
                        tone: 'neutral' as const,
                        dashed: true,
                        values: projection.costs,
                      },
                    ]
                  : []),
              ]}
              format={money}
              missing={t('notAvailable')}
              numbersLabel={t('whatIf.numbers')}
            />
          </Card>
          <Card contentClassName="flex flex-wrap items-center justify-between gap-3">
            <p className="font-bold">{sentence}</p>
            <div className="flex flex-wrap items-center">
              <output className="me-3 text-meta text-text-2 empty:me-0">
                {props.saved ? t('whatIf.saved', { month: month(props.goalsMonth) }) : ''}
              </output>
              <PreviewConfirmCard
                open={props.open}
                onOpenChange={props.onOpenChange}
                trigger={
                  <Button variant="primary" disabled={!goals}>
                    {t('whatIf.useAsGoals')}
                  </Button>
                }
                title={t('whatIf.previewTitle', { month: month(props.goalsMonth) })}
                confirmLabel={tForm('save')}
                pendingLabel={t('whatIf.saving')}
                cancelLabel={t('whatIf.cancel')}
                closeLabel={t('whatIf.close')}
                errorMessage={t('whatIf.failed')}
                confirmDisabled={!props.canConfirm}
                onConfirm={props.onConfirm}
                onCancel={() => undefined}
              >
                {goals && (
                  <div className="flex flex-col gap-3">
                    {view.hasGoals && <p>{t('whatIf.replaces', { month: month(props.goalsMonth) })}</p>}
                    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                      <dt>{t('whatIf.goal.sales')}</dt>
                      <dd className="text-end font-bold tabular-nums">{exact(goals.salesMinor)}</dd>
                      <dt>{t('whatIf.goal.profit')}</dt>
                      <dd className="text-end font-bold tabular-nums">{exact(goals.profitMinor)}</dd>
                      <dt>{t('whatIf.goal.newCompanies')}</dt>
                      <dd className="text-end font-bold tabular-nums">{format.number(goals.newCompanies)}</dd>
                      <dt>{t('whatIf.goal.lostCompanies')}</dt>
                      <dd className="text-end font-bold tabular-nums">{format.number(goals.lostCompanies)}</dd>
                    </dl>
                    <Field label={t('whatIf.reason')} help={t('whatIf.reasonHelp')}>
                      {(control) => (
                        <Textarea
                          {...control}
                          rows={2}
                          maxLength={500}
                          value={props.reason}
                          onChange={(event) => props.onReasonChange(event.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                )}
              </PreviewConfirmCard>
            </div>
          </Card>
          {!goals && <Note>{t('whatIf.noGoals')}</Note>}
        </div>
      </div>
      <Card contentClassName="flex flex-col gap-3">
        <h2 className="font-display text-section text-text">{t('whatIf.countsTitle')}</h2>
        <ul className="grid gap-x-5 gap-y-2 md:grid-cols-2">
          {view.companies && <li>{t('whatIf.companyPays', { amount: exact(view.companies.averageMinor) })}</li>}
          {view.plus && <li>{t('whatIf.plusPays', { amount: exact(view.plus.averageMinor) })}</li>}
          {!view.companies && <li>{t('whatIf.noCompanies')}</li>}
          {!view.plus && <li>{t('whatIf.noPlus')}</li>}
          {view.costsMonth && <li>{t('whatIf.costsFrom', { month: month(view.costsMonth) })}</li>}
          <li>{t('whatIf.starts')}</li>
          <li>{t('whatIf.cases')}</li>
          <li>{t('whatIf.notCounted')}</li>
        </ul>
      </Card>
    </>
  );
}
