'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Mix, Pipeline, Ring, Stat, Vbar } from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

const n = sample.numbers;
const applied = [52, 61, 58, 70, 66, 24, 88];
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
            <span key={String(ink)} className={ink ? 'rounded-card bg-text p-3 text-on-action' : 'p-3 text-text'}>
              <Ring {...ring} />
            </span>
          ))}
          <Ring {...ring} size="summary" />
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
      <State title={n.vbar}>
        <div className="max-w-105">
          <Vbar
            bars={applied.map((value, i) => ({
              label: n.days[i] ?? '',
              value,
              text: String(value),
              tone: i === applied.length - 1 ? 'on' : undefined,
            }))}
            unavailableLabel={t('score.unavailable')}
          />
        </div>
      </State>
      <State title={n.pipeline}>
        <Pipeline stages={stages} current={1} />
        <div className="max-w-80 rounded-card border border-border bg-surface p-4">
          <Pipeline stages={stages} current={1} mini />
        </div>
      </State>
    </Section>
  );
}
