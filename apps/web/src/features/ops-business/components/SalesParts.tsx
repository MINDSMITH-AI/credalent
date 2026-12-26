'use client';

// What My business and Sales both draw: money, month names, "Not yet available" and "Why sales changed".
import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { ValueBasis, Waterfall } from '@credalent/ui';
import type { Movement } from '../domain/figures.ts';
import { short } from '../domain/sales.ts';

export const aed = (minor: number) => formatMoney({ amountMinor: minor, currency: 'AED' }, defaultLocale);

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
