'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Chip } from '@credalent/ui';
import { Archive, Check, Clock } from 'lucide-react';
import type { ListedCountry, VatRuleWords } from '../domain/countries.ts';

const STATUS = {
  active: ['ok', <Check key="i" aria-hidden="true" />],
  scheduled: ['info', <Clock key="i" aria-hidden="true" />],
  retired: ['neutral', <Archive key="i" aria-hidden="true" />],
} as const;

export function CountryStatus({ status }: { status: ListedCountry['status'] }) {
  const t = useTranslations('ops.countries.status');
  const [tone, icon] = STATUS[status];
  return (
    <Chip tone={tone} icon={icon}>
      {t(status)}
    </Chip>
  );
}

/** "Standard, 5%" or "Reverse charge". */
export function useTreatment() {
  const t = useTranslations('ops.countries.treatment');
  return ({ treatment, rateBp }: VatRuleWords) => t(treatment, { rate: (rateBp ?? 0) / 10_000 });
}

/** Who saved a change: "System" for the launch data. */
export function useWho() {
  const t = useTranslations('ops.countries.history');
  return (who: string | null) => (who === null ? t('system') : who || t('unknown'));
}
