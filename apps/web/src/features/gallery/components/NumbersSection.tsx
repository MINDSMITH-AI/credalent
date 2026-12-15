'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Hbar, Mix, Pipeline, Ring, ScoreKey, Stat, Vbar } from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const n = sample.numbers;
// Vbar draws at most four bars (past values, the current one, then a target).
const applied = [52, 61, 58, 70, 66, 24, 88].slice(-4);
const counts = ['184', '96', '22', '9'];

/** AIV-P1-503: the Credalent Blue numeric components, on synthetic figures. */
export function NumbersSection() {
  const t = useTranslations();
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
    </Section>
  );
}
