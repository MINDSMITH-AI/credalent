'use client';

// The moderation queue (AIV-P5-026, #530), ported from AModeration.dc.html. Deviations:
// - The filter is the shared FilterTabs (a native radio group with counts), not the artboard's pressed buttons.
//   "Portfolio addresses" and "Reports" are left out: candidate portfolios were dropped (owner, 28 Dec 2026, #30).
// - "Appeals" is a tab of its own (AIV-P5-062), and appeals come first in "All": an owner is waiting for the answer.
// - The sidebar item carries no count: only Support's does (OpsShellClient).
// - No "Synthetic demo data" chip or assistant panel: the console frame has none (AIV-P1-335). The search box is the
//   frame's (ConsoleSearch, AIV-P5-063).
import type { Messages } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import { Card, Empty, FilterTabs, SuccessBanner } from '@credalent/ui';
import type { ReactNode } from 'react';
import { MODERATION_FILTERS, type AppealItem, type ModerationFilter, type QueueItem } from '../domain/moderation.ts';

type Props = {
  items: QueueItem[];
  appeals: AppealItem[];
  filter: ModerationFilter;
  onFilterChange: (filter: ModerationFilter) => void;
  /** True once a decision was recorded on this page, for the confirmation. */
  done: boolean;
  renderItem: (item: QueueItem) => ReactNode;
  renderAppeal: (item: AppealItem) => ReactNode;
};

type TabKey = keyof Messages['ops']['moderation']['tabs'];

export function ModerationQueue({ items, appeals, filter, onFilterChange, done, renderItem, renderAppeal }: Props) {
  const t = useTranslations('ops.moderation');
  const counts = { all: items.length + appeals.length, listings: items.length, appeals: appeals.length };
  return (
    <div className="flex flex-col gap-6">
      <FilterTabs
        label={t('filter')}
        value={filter}
        onValueChange={(value) => onFilterChange(value as ModerationFilter)}
        tabs={MODERATION_FILTERS.map((id) => ({
          value: id,
          label: t(`tabs.${id satisfies TabKey}`),
          count: counts[id],
        }))}
      />
      <SuccessBanner>{done && t('done')}</SuccessBanner>
      {counts[filter] === 0 ? (
        <Card flush>
          <Empty level={2} title={t('empty')} />
        </Card>
      ) : (
        // shortcut: the whole queue is listed, as the read returns it; page it (shared Pager, 10) when a queue outgrows a screen.
        <ul className="flex flex-col gap-4">
          {filter !== 'listings' && appeals.map((item) => <li key={item.decisionId}>{renderAppeal(item)}</li>)}
          {filter !== 'appeals' && items.map((item) => <li key={item.jobId}>{renderItem(item)}</li>)}
        </ul>
      )}
      <p className="text-meta text-text-2">{t('showing', { shown: counts[filter], total: counts.all })}</p>
    </div>
  );
}
