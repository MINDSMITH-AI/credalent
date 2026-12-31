'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, RadioGroup } from '@credalent/ui';
import { MergePreview } from '@/features/ranking';
import { ANSWERS, type Answer, type asking, type SheetImportView } from '../domain/sheetImport.ts';

// AIV-P1-789: the rows of a sheet that match two people, each with its question. No artboard draws it: it uses the shared
// RadioGroup and the ranking's merge preview. Nothing is preselected, and nothing is joined until "Add" is confirmed.
// shortcut: one card per row, not a table: a sheet matches a handful of pairs; page them past about ten.
export function RowChoices({
  asks,
  joins,
  changed,
  onAnswer,
}: {
  asks: ReturnType<typeof asking>;
  joins: NonNullable<SheetImportView['joins']>;
  /** Rows the last confirm found changed since the check was read. */
  changed: readonly number[];
  onAnswer: (row: number, answer: Answer) => void;
}) {
  const t = useTranslations('sheetImport.check.choices');
  const unnamed = useTranslations('ranking')('unnamed');
  return (
    <section aria-labelledby="sheet-choices" className="flex flex-col gap-3">
      <h4 id="sheet-choices" className="text-card text-text">
        {t('title')}
      </h4>
      {changed.length > 0 && (
        <p role="alert" className="text-body text-text">
          {t('changed', { count: changed.length, rows: changed.join(', ') })}
        </p>
      )}
      {asks.map(({ row, match, answer }) => {
        const names = { email: match.email.name ?? unnamed, phone: match.phone.name ?? unnamed };
        const join = joins[row];
        return (
          <Card key={row} contentClassName="flex flex-col gap-3">
            <RadioGroup
              legend={t('legend', { row, ...names })}
              name={`sheet-row-${row}`}
              required
              options={ANSWERS.map((value) => ({
                value,
                label: value === 'join' && !match.joinInto ? t('joinAdmin') : t(value, names),
                ...(value === 'join' && !match.joinInto && { disabled: true }),
              }))}
              value={answer ?? ''}
              onValueChange={(value) => onAnswer(row, value as Answer)}
            />
            {answer === 'join' && join && (
              <div>
                <MergePreview of={join} />
              </div>
            )}
          </Card>
        );
      })}
    </section>
  );
}
