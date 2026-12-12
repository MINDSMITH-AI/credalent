'use client';

import type { Messages } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Kpi, Note } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import {
  basisKind,
  figure,
  isApproximate,
  type MetricReading,
  type MetricValue,
  type NextStep,
} from '../domain/value.ts';

// AIV-P1-516: "Supporting metrics" as the Kpi cards of R-Impact (docs/01-design/artboards/R-Impact.dc.html), where
// AIV-P2-026 drew a table. Deviations, each for a rule or data Credalent does not hold:
// - the metrics are Credalent's five (shortlist acceptance, evidence found, time to decision, candidates interviewed per
//   hire, hiring owner hours per hire), not the artboard's "Time to shortlist" and "Scores backed by evidence" over all
//   open jobs; "Hires performing at 6 months" is drawn as it is, "Not yet available" until a hire reaches 6 months;
// - a card shows the observed figure; with none, the projection; with none, the baseline, said in words ("Industry
//   figure, not yours yet" for an illustrative one, "Your baseline" for the workspace's own): every figure carries its
//   basis, and a metric with nothing shows "Not yet available", never a 0 (AGENTS.md 1.7);
// - each card keeps its definition (AIV-P1-326) and its next step, a link to where it is done;
// - the label reads "Shortlist acceptance rate" (Credalent's metric), not the artboard's "Shortlist accepted by client";
// - no icon tiles, no "Export": nothing in Credalent exports this page.

type Key = keyof Messages['value']['supporting']['metrics'];
export type SupportingRow = { reading: MetricReading; next: NextStep };

export type SupportingView = { status: 'ready'; rows: SupportingRow[] } | { status: 'error'; onRetry: () => void };

// The metrics whose sample ("5 of 8", "4 decisions") sits under the value.
const samples: readonly string[] = ['shortlist_acceptance_rate', 'evidence_coverage', 'time_to_decision'];
const illustrative: readonly string[] = ['candidates_interviewed_per_completed_hire', 'hiring_manager_hours_per_hire'];

const NONE = { basis: 'not_yet_available', value: null } as const;

/** The value a card shows: the observed figure, else the projection, else the baseline, else none. */
function shownOf({ actual, projection, baseline }: MetricReading): MetricValue {
  if (actual.value !== null) return actual;
  if (projection.value !== null) return projection;
  return baseline.value !== null ? baseline : NONE;
}

function Detail({ reading }: { reading: MetricReading }) {
  const t = useTranslations('value.supporting');
  const tBasis = useTranslations('insights.basis');
  const tNote = useTranslations('insights.note');
  const tValue = useTranslations('value');
  const { actual, baseline } = reading;
  const shown = shownOf(reading);
  const baselineText = figure(reading.key, baseline);
  const sample = actual.basis !== 'not_yet_available' ? actual.sample : undefined;
  const small = actual.basis !== 'not_yet_available' && actual.note === 'small_sample';
  const baselineLine =
    shown === baseline && baseline.basis !== 'not_yet_available'
      ? baseline.source
        ? t('yourBaseline', { source: baseline.source })
        : t('industry')
      : illustrative.includes(reading.key)
        ? t('baseline', {
            value:
              baselineText === null
                ? tBasis('not_yet_available')
                : isApproximate(baseline)
                  ? tValue('about', { value: baselineText })
                  : baselineText,
          })
        : reading.key === 'time_to_decision' && baseline.basis === 'not_yet_available'
          ? t('noBaseline')
          : null;
  return (
    <span className="flex flex-col gap-0.5">
      <span>{t(`definitions.${reading.key as Key}`)}</span>
      {sample && samples.includes(reading.key) && (
        <span className="tabular-nums">{t(`sample.${reading.key as 'shortlist_acceptance_rate'}`, sample)}</span>
      )}
      {small && <span>{tNote('small_sample')}</span>}
      {baselineLine && <span>{baselineLine}</span>}
    </span>
  );
}

function NextStepLink({ next }: { next: NextStep }) {
  const t = useTranslations('value.supporting.next');
  const text = t(next.key as 'afterFirstHire', { count: next.count ?? 0 });
  const link = 'font-bold text-action-text hover:underline';
  if (!next.href) return <span className="text-meta text-text-2">{text}</span>;
  return next.href.startsWith('#') ? (
    <a href={next.href} className={link}>
      {text}
    </a>
  ) : (
    // The pack's path is built from opaque ids, which typed routes cannot check.
    <Link href={next.href as Route} className={link}>
      {text}
    </Link>
  );
}

/** The figure a card shows; an illustrative baseline reads "about N", as everywhere (AIV-P1-326). */
function headline(reading: MetricReading, shown: MetricValue, about: (value: string) => string) {
  const text = figure(reading.key, shown);
  return text !== null && isApproximate(shown) ? about(text) : text;
}

export function SupportingMetrics({ view }: { view: SupportingView }) {
  const t = useTranslations('value.supporting');
  const tBasis = useTranslations('insights.basis');
  const tValue = useTranslations('value');
  if (view.status === 'error')
    return (
      <section aria-labelledby="supporting-title" className="flex flex-col gap-3 lg:col-span-full">
        <h2 id="supporting-title" className="font-display text-section text-text">
          {t('title')}
        </h2>
        <Note tone="err" lead={t('errorLead')}>
          <span role="alert">{t('error')}</span>
        </Note>
        <Button className="self-start" onClick={view.onRetry}>
          {t('retry')}
        </Button>
      </section>
    );
  return (
    <section aria-labelledby="supporting-title" className="flex min-w-0 flex-col gap-3 lg:col-span-7">
      <h2 id="supporting-title" className="font-display text-section text-text">
        {t('title')}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {view.rows.map(({ reading, next }) => {
          const shown = shownOf(reading);
          const kind = basisKind(shown);
          return (
            <Kpi
              key={reading.key}
              label={t(`metrics.${reading.key as Key}`)}
              value={headline(reading, shown, (v) => tValue('about', { value: v }))}
              // With no figure the card says "Not yet available" in words; its basis prop is not read then.
              basis={kind === 'not-available' ? 'observed' : kind}
              basisLabel={tBasis(shown.basis)}
              notAvailableLabel={tBasis('not_yet_available')}
              detail={<Detail reading={reading} />}
              action={next.key === 'none' ? undefined : <NextStepLink next={next} />}
            />
          );
        })}
        <Kpi
          label={t('performing.label')}
          value={null}
          basis="observed"
          basisLabel={tBasis('observed')}
          notAvailableLabel={tBasis('not_yet_available')}
          detail={t('performing.detail')}
        />
      </div>
    </section>
  );
}
