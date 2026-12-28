'use client';

// The moderation queue (AIV-P5-026, #530), ported from AModeration.dc.html. Deviations:
// - The filter is the shared FilterTabs (a native radio group with counts), not the artboard's pressed buttons.
//   "Portfolio addresses" and "Reports" read "Not yet available" instead of a count: part 2 (AIV-P4-008, #171) and
//   reporting (no ticket yet) are not built, so choosing either says so instead of listing anything (AGENTS.md 1.7).
// - Only job listings are drawn; the artboard's portfolio address and report cards wait for those sources.
// - The sidebar item carries no count: only Support's does (OpsShellClient).
// - No "Synthetic demo data" chip or assistant panel: the console frame has none (AIV-P1-335). The search box is the
//   frame's (ConsoleSearch, AIV-P5-063).
import type { Messages } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import { Card, Empty, FilterTabs, SuccessBanner } from '@credalent/ui';
import type { ReactNode } from 'react';
import { MODERATION_FILTERS, NOT_YET_AVAILABLE, type ModerationFilter, type QueueItem } from '../domain/moderation.ts';

type Props = {
  items: QueueItem[];
  filter: ModerationFilter;
  onFilterChange: (filter: ModerationFilter) => void;
  /** True once a decision was recorded on this page, for the confirmation. */
  done: boolean;
  renderItem: (item: QueueItem) => ReactNode;
};

type TabKey = keyof Messages['ops']['moderation']['tabs'];

export function ModerationQueue({ items, filter, onFilterChange, done, renderItem }: Props) {
  const t = useTranslations('ops.moderation');
  const unavailable = NOT_YET_AVAILABLE.includes(filter);
  return (
    <div className="flex flex-col gap-6">
      <FilterTabs
        label={t('filter')}
        value={filter}
        onValueChange={(value) => onFilterChange(value as ModerationFilter)}
        tabs={MODERATION_FILTERS.map((id) => ({
          value: id,
          label: t(`tabs.${id satisfies TabKey}`),
          count: NOT_YET_AVAILABLE.includes(id) ? t('notYetAvailable') : items.length,
        }))}
      />
      <SuccessBanner>{done && t('done')}</SuccessBanner>
      {unavailable ? (
        <Card flush>
          <Empty level={2} title={t(filter === 'portfolio' ? 'portfolioLater' : 'reportsLater')} />
        </Card>
      ) : items.length === 0 ? (
        <Card flush>
          <Empty level={2} title={t('empty')} />
        </Card>
      ) : (
        // shortcut: the whole queue is listed, as the read returns it; page it (shared Pager, 10) when a queue outgrows a screen.
        <ul className="flex flex-col gap-4">
          {items.map((item) => (
            <li key={item.jobId}>{renderItem(item)}</li>
          ))}
        </ul>
      )}
      {!unavailable && (
        <p className="text-meta text-text-2">{t('showing', { shown: items.length, total: items.length })}</p>
      )}
    </div>
  );
}
