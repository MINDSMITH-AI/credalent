'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogClose, DialogFooter, Input, Label, ValueBasis, Card } from '@credalent/ui';
import { useId, type CSSProperties } from 'react';
import {
  barWidths,
  basisKind,
  figure,
  hiresOf,
  isApproximate,
  projectionNote,
  type BaselineView,
  type MetricReading,
  type MetricValue,
  type Rounds,
} from '../domain/value.ts';

// AIV-P2-025: the North Star card on the Main artboard (docs/01-design/artboards/Main.dc.html). Deviations:
// - the artboard's "North Star" tag is dropped (the page title and card heading already name it), the pass line reads
//   "Target" for "Pilot pass line" (the figure is a baseline-derived target, not a pass/fail gate), and a missing value
//   reads "—" for "n/a" (a dash with the value-basis marker beside it is not read as a number);
// - each row's value carries its value-basis marker (the pass line is a baseline: it is cut from one), where the artboard
//   relies on the bar's drawing alone; the scenario asks for each value "with its marker" (AGENTS.md 1.7);
// - the observed row draws a solid bar once a hire completes, with "1 hire, small sample" under the figure;
// - "What it means." is written from the figures: the projection against the baseline in words and the interviews it
//   rests on, and whether the baseline is the illustrative figure or the workspace's own (with its source); before a
//   projection is counted it says which rounds are under way or held, from the interviews themselves (AIV-P1-326), and
//   only with no interview on an open job that there is no projection;
// - an illustrative baseline reads "about 18" where the artboard draws "~18": one way for every approximate figure;
// - "Add your baseline" opens the shared Dialog (a positive number and its source, both required), which the artboard
//   does not draw; it is offered only to admins and recruiters (`baseline` is null for anyone else).

const KEY = 'interviews_per_completed_hire' as const;

function Row({
  label,
  value,
  width,
  bar,
}: {
  label: string;
  value: MetricValue;
  width: number;
  bar: 'outline' | 'pass' | 'hatch' | 'solid';
}) {
  const t = useTranslations('value.northStar');
  const tBasis = useTranslations('insights.basis');
  const tValue = useTranslations('value');
  const text = figure(KEY, value);
  // Width only: the bar's length is the figure's, relative to the longest (layout, not colour).
  const style: CSSProperties = { width: `${width}%` };
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-3">
      <span className="text-meta text-text-2">{label}</span>
      <span className="relative block h-4">
        {value.value === null ? (
          <span className="block h-4 rounded-xs border border-border bg-surface-subtle" />
        ) : bar === 'pass' ? (
          <>
            <span className="absolute start-0 top-[7px] border-t-[1.5px] border-dotted border-text-3" style={style} />
            <span className="absolute top-0 h-4 w-0.5 bg-text" style={{ insetInlineStart: `${width}%` }} />
          </>
        ) : (
          <span
            className={
              bar === 'outline'
                ? 'block h-4 rounded-xs border-[1.5px] border-text-2'
                : bar === 'hatch'
                  ? 'block h-4 rounded-xs score-hatch'
                  : 'block h-4 rounded-xs bg-text'
            }
            style={style}
          />
        )}
      </span>
      <span className="flex items-center justify-end gap-2">
        <span className={value.value === null ? 'font-semibold text-text-3' : 'font-semibold tabular-nums'}>
          {text === null ? t('none') : isApproximate(value) ? tValue('about', { value: text }) : text}
        </span>
        <ValueBasis basis={basisKind(value)} label={tBasis(value.basis)} />
      </span>
    </div>
  );
}

export function NorthStarCard({
  reading,
  passLine,
  baseline,
  rounds,
}: {
  reading: MetricReading;
  passLine: MetricValue;
  /** The open jobs' interview rounds, from the interviews module. */
  rounds: Rounds;
  /** "Add your baseline", for admins and recruiters; null for anyone else. */
  baseline: BaselineView | null;
}) {
  const t = useTranslations('value.northStar');
  const tBasis = useTranslations('insights.basis');
  const { actual, baseline: base, projection } = reading;
  const observed = figure(KEY, actual);
  const own = base.basis === 'baseline' && base.source !== undefined;
  const note = projectionNote(projection, base, rounds);
  const [wBase, wPass, wProj, wObs] = barWidths([base, passLine, projection, actual]);
  const hires = hiresOf(reading);
  return (
    <Card
      as="section"
      aria-labelledby="north-star-title"
      className="flex min-w-0 flex-col lg:col-span-5"
      contentClassName="flex flex-1 flex-col justify-between gap-6"
    >
      <h2 id="north-star-title" className="font-display text-section text-text">
        {t('title')}
      </h2>
      <div className="flex flex-col gap-1.5">
        {observed === null ? (
          <>
            <span className="font-display text-[26px] leading-8 font-bold tracking-tight">
              {tBasis('not_yet_available')}
            </span>
            <p className="text-body text-text-2">{t('noHire')}</p>
          </>
        ) : (
          <>
            <span className="flex flex-wrap items-center gap-3">
              <span className="font-display text-[26px] leading-8 font-bold tracking-tight tabular-nums">
                {observed}
              </span>
              <ValueBasis basis="observed" label={tBasis('observed')} />
            </span>
            <p className="text-body text-text-2">
              {t('hires', { count: hires, small: String('note' in actual && actual.note === 'small_sample') })}
            </p>
          </>
        )}
      </div>
      <div className="flex flex-col gap-4">
        <Row label={own ? t('yourBaseline') : t('baseline')} value={base} width={wBase ?? 0} bar="outline" />
        <Row label={t('target')} value={passLine} width={wPass ?? 0} bar="pass" />
        <Row label={t('projection')} value={projection} width={wProj ?? 0} bar="hatch" />
        <Row label={t('observed')} value={actual} width={wObs ?? 0} bar="solid" />
      </div>
      <div className="flex flex-col gap-2.5 border-t border-border pt-4">
        <p className="text-body">
          <strong className="font-semibold">{t('meaningLabel')}</strong>{' '}
          <span className="text-text-2">
            {note.key === 'projection'
              ? `${t('projectionMeaning', { fraction: note.fraction })} ${t('restsOn', { interviews: note.interviews, jobs: note.jobs })}`
              : note.key === 'counting'
                ? t('counting', { state: note.state, jobs: note.jobs })
                : t('noProjection')}{' '}
            {own ? t('own', { source: base.source ?? '' }) : t('illustrative')}
          </span>
        </p>
        {baseline && <BaselineDialog view={baseline} />}
      </div>
    </Card>
  );
}

function BaselineDialog({ view }: { view: BaselineView }) {
  const t = useTranslations('value.baseline');
  const id = useId();
  return (
    <Dialog
      title={t('title')}
      description={t('description')}
      closeLabel={t('close')}
      open={view.open}
      onOpenChange={view.onOpenChange}
      trigger={
        <Button size="compact" className="self-start">
          {t('open')}
        </Button>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void view.onSave();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-value`}>{t('value')}</Label>
          <Input
            id={`${id}-value`}
            inputMode="decimal"
            aria-required="true"
            aria-invalid={view.errors.value || undefined}
            aria-describedby={view.errors.value ? `${id}-value-error` : undefined}
            value={view.values.value}
            onChange={(event) => view.onChange('value', event.target.value)}
          />
          {view.errors.value && (
            <span id={`${id}-value-error`} role="alert" className="text-meta text-err-text">
              {t('valueError')}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-source`}>{t('source')}</Label>
          <Input
            id={`${id}-source`}
            maxLength={200}
            aria-required="true"
            placeholder={t('sourceHint')}
            aria-invalid={view.errors.source || undefined}
            aria-describedby={view.errors.source ? `${id}-source-error` : undefined}
            value={view.values.source}
            onChange={(event) => view.onChange('source', event.target.value)}
          />
          {view.errors.source && (
            <span id={`${id}-source-error`} role="alert" className="text-meta text-err-text">
              {t('sourceError')}
            </span>
          )}
        </div>
        <DialogFooter>
          {view.failed && (
            <p role="alert" className="w-full text-meta text-err-text">
              {t('failed')}
            </p>
          )}
          <DialogClose asChild>
            <Button type="button">{t('cancel')}</Button>
          </DialogClose>
          <Button type="submit" variant="primary">
            {view.pending ? t('saving') : t('save')}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
