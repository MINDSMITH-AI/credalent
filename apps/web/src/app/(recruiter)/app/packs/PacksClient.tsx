'use client';

import { useTranslations } from '@credalent/i18n/react';
import { FilterTabs, PageLayout, Toolbar } from '@credalent/ui';
import { useState } from 'react';
import { PacksList } from '@/features/decision-pack/components/PacksList.tsx';
import {
  inPackFilter,
  PACK_FILTERS,
  type PackFilter,
  type PacksListRow,
} from '@/features/decision-pack/domain/packsList.ts';

export function PacksClient({ rows, initial }: { rows: PacksListRow[]; initial: PackFilter }) {
  const t = useTranslations();
  const [filter, setFilter] = useState(initial);
  return (
    <PageLayout
      title={t('shell.nav.packs')}
      description={t('packsList.description', { count: rows.length, waiting: inPackFilter(rows, 'waiting').length })}
      toolbar={
        rows.length > 0 && (
          <Toolbar
            label={t('packsList.filterLabel')}
            start={
              <FilterTabs
                bare
                label={t('packsList.filterLabel')}
                tabs={PACK_FILTERS.map((value) => ({
                  value,
                  label: t(`packsList.filters.${value}`),
                  count: inPackFilter(rows, value).length,
                }))}
                value={filter}
                onValueChange={(value) => setFilter(PACK_FILTERS.find((each) => each === value) ?? 'all')}
              />
            }
          />
        )
      }
    >
      <PacksList view={{ status: 'ready', rows: inPackFilter(rows, filter) }} filtered={rows.length > 0} />
    </PageLayout>
  );
}
