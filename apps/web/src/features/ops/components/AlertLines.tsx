import { useTranslations } from '@credalent/i18n/react';
import { Card, Field, Input } from '@credalent/ui';
import { LINE_KEYS, LINE_MAX, lineValue, type AlertLinesView, type LineKey } from '../domain/alertLines.ts';
import { ReasonedChange } from './ReasonedChange.tsx';

const WORDS = {
  agreementMin: { line: 'agreement', field: 'agreementField' },
  overridesMax: { line: 'overrides', field: 'overridesField' },
  disputesMax: { line: 'disputes', field: 'disputesField' },
} as const;

/**
 * "Alert lines" (AQuality artboard, AIV-P5-024): the three lines, and changing them with a reason on the shared
 * preview-confirm card, which shows each change before it is saved.
 */
export function AlertLinesCard(view: AlertLinesView) {
  const t = useTranslations('ops.quality');
  const tl = useTranslations('ops.quality.lines');
  const c = useTranslations('ops.workspaces.change');
  const value = (key: LineKey, n: number) =>
    key === 'disputesMax' ? tl('disputesValue', { count: n }) : t('percent', { value: n });
  const changes = LINE_KEYS.flatMap((key) => {
    const next = lineValue(key, view.typed[key]);
    return next === null || next === view.lines[key]
      ? []
      : [
          {
            key,
            text: tl('preview', {
              line: tl(WORDS[key].line),
              before: value(key, view.lines[key]),
              after: value(key, next),
            }),
          },
        ];
  });
  return (
    <section aria-labelledby="quality-lines">
      <Card className="flex flex-col gap-2">
        <h2 id="quality-lines" className="font-display text-section text-text">
          {tl('title')}
        </h2>
        <p className="text-meta text-text-2">{tl('intro')}</p>
        <dl>
          {LINE_KEYS.map((key) => (
            <div key={key} className="flex justify-between gap-4 border-t border-border py-2.5">
              <dt className="text-text-2">{tl(WORDS[key].line)}</dt>
              <dd className="shrink-0 text-end font-bold whitespace-nowrap tabular-nums">
                {value(key, view.lines[key])}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-meta text-text-2">{tl('disputesUnchecked')}</p>
        {view.canChange && (
          <ReasonedChange
            labels={{
              open: tl('change'),
              title: tl('confirmTitle'),
              body: tl('body'),
              confirm: c('confirm'),
              pending: tl('pending'),
              cancel: c('cancel'),
              close: c('close'),
              failed: c('failed'),
              reason: c('reason'),
            }}
            open={view.open}
            onOpenChange={view.onOpenChange}
            reason={{ value: view.reason, onChange: view.onReasonChange, hint: tl('hint') }}
            canConfirm={view.canConfirm}
            onConfirm={view.onConfirm}
            done={view.done ? tl('done') : null}
          >
            <div className="mt-4 flex flex-col gap-3">
              {LINE_KEYS.map((key) => (
                <Field
                  key={key}
                  label={tl(WORDS[key].field)}
                  error={lineValue(key, view.typed[key]) === null ? tl('range', { max: LINE_MAX[key] }) : undefined}
                >
                  {(control) => (
                    <Input
                      {...control}
                      inputMode="numeric"
                      value={view.typed[key]}
                      onChange={(e) => view.onTyped(key, e.target.value.trim())}
                    />
                  )}
                </Field>
              ))}
              <div aria-live="polite" className="text-meta font-bold tabular-nums">
                {changes.length === 0 ? (
                  <p>{tl('noChange')}</p>
                ) : (
                  <ul>
                    {changes.map(({ key, text }) => (
                      <li key={key}>{text}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </ReasonedChange>
        )}
      </Card>
    </section>
  );
}
