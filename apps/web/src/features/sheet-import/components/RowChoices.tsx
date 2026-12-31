'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, RadioGroup } from '@credalent/ui';
import { MergePreview } from '@/features/ranking';
import { ANSWERS, onJobIn, type Answer, type asking, type SheetImportView } from '../domain/sheetImport.ts';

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
  const separator = useTranslations('sheetImport.check')('listSeparator');
  const unnamed = useTranslations('ranking')('unnamed');
  // A row that changed so that it asks nothing now: said once, until the next confirm.
  const [again, settled] = [true, false].map((asked) => changed.filter((c) => asks.some((a) => a.row === c) === asked));
  const notice = (key: 'changed' | 'settled', rows: readonly number[] = []) =>
    rows.length > 0 && <p>{t(key, { count: rows.length, rows: rows.join(separator) })}</p>;
  return (
    <section aria-label={t('title')} className="flex flex-col gap-3">
      {asks.length > 0 && <h4 className="text-card text-text">{t('title')}</h4>}
      {changed.length > 0 && (
        <div role="alert" className="text-body text-text">
          {notice('changed', again)}
          {notice('settled', settled)}
        </div>
      )}
      {asks.map(({ row, cv, match, answer }) => {
        const names = { email: match.email.name ?? unnamed, phone: match.phone.name ?? unnamed };
        const join = joins[row];
        const option = (value: Answer): { label: string; disabled?: boolean } => {
          if (value === 'skip') return { label: t('skip') };
          if (value === 'join') {
            if (!match.joinInto) return { label: t('joinAdmin'), disabled: true };
            // Its preview could not be read: one of the two changed while the page loaded.
            if (!join) return { label: t('joinReload'), disabled: true };
            const state = onJobIn(match);
            return { label: state ? t('joinOnJob', { state, cv }) : t('join') };
          }
          const state = match[value].onJob;
          return state
            ? { label: t('apartOnJob', { name: names[value], state }), disabled: true }
            : { label: t(value, names) };
        };
        return (
          <Card key={row} contentClassName="flex flex-col gap-3">
            <RadioGroup
              legend={t('legend', { row, ...names })}
              name={`sheet-row-${row}`}
              required
              options={ANSWERS.map((value) => ({ value, ...option(value) }))}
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
