'use client';

import { useTranslations } from '@credalent/i18n/react';
import { SegmentedControl } from '@credalent/ui';
import type { PeopleViewName } from '../domain/viewParam.ts';

/** Candidates' two views: "In a live process" (the default) and "All people" (AIV-P2-139). */
export function PeopleViewSwitch({
  value,
  onChange,
}: {
  value: PeopleViewName;
  onChange: (view: PeopleViewName) => void;
}) {
  const t = useTranslations('people.view');
  return (
    <SegmentedControl
      legend={t('legend')}
      className="[&>legend]:sr-only"
      value={value}
      onValueChange={(next) => onChange(next === 'all' ? 'all' : 'live')}
      options={[
        { value: 'live', label: t('live') },
        { value: 'all', label: t('all') },
      ]}
    />
  );
}
