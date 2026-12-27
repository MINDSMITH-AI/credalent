'use client';

// What My business and Sales both draw: money, month names, "Not yet available" and "Why sales changed".
import { defaultLocale, formatAmount, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { ValueBasis, Waterfall } from '@credalent/ui';
import type { Movement } from '../domain/figures.ts';
import { short } from '../domain/sales.ts';

// The artboards read in whole dirhams; under AED 1,000 the fils still matter ("AED 96.30" for one request).
const whole = (minor: number) => (Math.abs(minor) >= 100_000 ? Math.round(minor / 100) * 100 : minor);
export const aed = (minor: number) => formatMoney({ amountMinor: whole(minor), currency: 'AED' }, defaultLocale);
/** The same without the currency, for a table that names it once. */
export const plainAed = (minor: number) => formatAmount({ amountMinor: whole(minor), currency: 'AED' }, defaultLocale);

/** A card's big figure: "154,493" or "1.85 M", with a small "AED" beside it. */
export const kpiMoney = (minor: number | null | undefined) =>
  typeof minor === 'number'
    ? {
        value:
          Math.abs(minor) < 100_000_000
            ? plainAed(minor)
            : new Intl.NumberFormat('en-AE', { notation: 'compact', maximumFractionDigits: 2 })
                .format(minor / 100)
                .replace(/M$/, ' M'),
        unit: 'AED',
      }
    : { value: null };

/** `2026-12` as "December", or "Dec" for a chart's axis. */
export function useMonthName() {
  const format = useFormatter();
  return (month: string, length: 'long' | 'short' = 'long') =>
    format.dateTime(new Date(`${month}-01T00:00:00Z`), { month: length, timeZone: 'UTC' });
}

export function Basis({ kind = 'observed' }: { kind?: 'observed' | 'projection' | 'not-available' }) {
  const t = useTranslations('ops.business');
  const key = kind === 'not-available' ? 'notAvailable' : kind;
  return <ValueBasis basis={kind} label={t(key)} />;
}

export function ChangeChart({ movement, label }: { movement: Movement; label: string }) {
  const t = useTranslations('ops.business.sales.change');
  const steps = [
    ['open', movement.open, 'total'],
    ['added', movement.added, 'change'],
    ['more', movement.more, 'change'],
    ['less', movement.less, 'change'],
    ['left', movement.left, 'change'],
    ['close', movement.close, 'total'],
  ] as const;
  return (
    <Waterfall
      label={label}
      steps={steps.map(([key, value, kind]) => ({ key, value, kind, label: t(key) }))}
      format={short}
    />
  );
}
