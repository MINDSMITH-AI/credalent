'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Hbar, LineChart, Mix, PeriodBars, Pipeline, Ring, ScoreKey, Stat, Vbar, Waterfall } from '@credalent/ui';
import { useState } from 'react';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const n = sample.numbers;
// Vbar draws at most four bars (past values, the current one, then a target).
const applied = [52, 61, 58, 70, 66, 24, 88].slice(-4);
const counts = ['184', '96', '22', '9'];
const months = n.months.map((label) => ({ key: label, label }));
const whole = new Intl.NumberFormat('en');
const aed = (value: number) => `AED ${whole.format(value)}`;
const profit = n.sales.map((value, i) => (value === null ? null : value - (n.costs[i] ?? 0)));
const moneyIn = 178_000;
const moneySteps = [
  { key: 'in', label: n.moneyIn, value: moneyIn, kind: 'total' as const },
  ...n.moneyOut.map((label, i) => ({ key: label, label, value: n.spent[i] ?? 0, kind: 'change' as const })),
  { key: 'left', label: n.left, value: n.spent.reduce((sum, v) => sum + v, moneyIn), kind: 'total' as const },
];

/** AIV-P1-503: the Credalent Blue numeric components, on synthetic figures. */
export function NumbersSection() {
  const t = useTranslations();
  const [month, setMonth] = useState('Dec');
  const ring = {
    value: 68,
    upTo: 84,
    label: t('score.backedUpToCompact', { backed: 68, upTo: 84 }),
    unit: t('evidenceProfile.simple.ofHundred'),
    unavailableLabel: t('score.unavailable'),
  };
  const stages = n.stages.map((label, i) => ({ label, count: counts[i] ?? '', href: `#numbers-${i}` }));
  return (
    <Section id="numbers" title={sample.sections.numbers}>
      <State title={n.ring}>
        <div className="flex flex-wrap items-center gap-6">
          {[false, true].map((ink) => (
            <span key={String(ink)} className={ink ? 'rounded-card bg-panel p-3 text-on-panel' : 'p-3 text-text'}>
              <Ring {...ring} />
            </span>
          ))}
          <Ring {...ring} size="summary" />
          <Ring {...ring} size="compact" />
          <Ring {...ring} size="inline" />
        </div>
      </State>
      <State title={n.stat}>
        <div className="flex flex-wrap items-center gap-8">
          <Ring {...ring} size="summary" />
          <Stat value={n.upTo} caption={n.ifClaims} />
          <Stat value={n.atTarget} caption={n.competencies} />
        </div>
      </State>
      <State title={n.mix}>
        <div className="max-w-105">
          <Mix
            backed={96}
            claim={54}
            unknown={34}
            label={n.mixLabel}
            keyLabels={n.key}
            unavailableLabel={t('score.unavailable')}
          />
        </div>
      </State>
      {/* AIV-P1-513: the key alone, stacked, as Compare's table corner draws it. */}
      <State title={n.scoreKey}>
        <ScoreKey labels={n.key} column />
      </State>
      <State title={n.vbar}>
        <div className="max-w-105">
          <Vbar
            bars={applied.map((value, i) => ({
              label: n.days[i + 3] ?? '',
              value,
              text: String(value),
              tone: i === applied.length - 1 ? 'on' : undefined,
            }))}
            unavailableLabel={t('score.unavailable')}
          />
        </div>
      </State>
      <State title={n.hbar}>
        <div className="max-w-105">
          <Hbar
            max={184}
            unavailableLabel={t('score.unavailable')}
            rows={n.stages.map((label, i) => ({ label, value: Number(counts[i]), text: counts[i] ?? '' }))}
          />
        </div>
      </State>
      <State title={n.pipeline}>
        <Pipeline stages={stages} current={1} />
        <Card className="max-w-lg">
          <Pipeline stages={stages} current={1} mini />
        </Card>
      </State>
      {/* AIV-P2-222: the business dashboard's month charts. */}
      <State title={n.lineChart}>
        <LineChart
          label={n.lineChart}
          periods={months}
          series={[
            { name: n.salesName, tone: 'action', values: [...n.sales] },
            { name: n.costsName, tone: 'neutral', dashed: true, values: [...n.costs] },
          ]}
          format={aed}
          selected={month}
          onSelect={setMonth}
          missing={n.notAvailable}
          numbersLabel={n.showNumbers}
        />
      </State>
      <State title={n.periodBars}>
        <PeriodBars
          label={n.periodBars}
          bars={months.map((period, i) => ({ ...period, value: profit[i] ?? null }))}
          format={aed}
          missing={n.notAvailable}
          selected={month}
          onSelect={setMonth}
        />
      </State>
      <State title={n.waterfall}>
        <Waterfall label={n.waterfall} steps={moneySteps} format={aed} />
      </State>
    </Section>
  );
}
