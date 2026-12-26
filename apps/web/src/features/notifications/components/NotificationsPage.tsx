// /app/notifications (R-Notify, AIV-P2-181). Deviations from the artboard, besides the rows' (see NotificationList.tsx):
// - "How we tell you" and "Quiet time" sit beside the list from 1280 px, under it below that (HowWeTellYou.tsx).
// - Older rows are drawn as the others are, with their button under the text, not beside the age.
// - 10 rows a page with the shared Pager, and an "Earlier" section for rows older than a week (kept 90 days).
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, FilterTabs, PageHeader, Pager } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import {
  listHref,
  PAGE_SIZE,
  tabs,
  type NotificationList as List,
  type NotificationsPageActions,
} from '../domain/notifications.ts';
import type { HowWeTellYouProps } from '../domain/choices.ts';
import { HowWeTellYou } from './HowWeTellYou.tsx';
import type { NotificationTab } from '@credalent/notifications';
import { NotificationList } from './NotificationList.tsx';

export type NotificationsPageProps = {
  list: List;
  tab: NotificationTab;
  actions: NotificationsPageActions;
  choices: HowWeTellYouProps;
};

export function NotificationsPage({ list, tab, actions, choices }: NotificationsPageProps) {
  const t = useTranslations('bell');
  const pager = useTranslations('pager');
  const pages = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
  const from = (list.page - 1) * PAGE_SIZE;
  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('lead')}
        actions={
          <Button disabled={actions.busy} onClick={actions.onMarkAll}>
            {t('markAll')}
          </Button>
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card flush>
          <div className="px-5 pt-3">
            <FilterTabs
              label={t('show')}
              value={tab}
              onValueChange={(value) => actions.onTabChange(tabs.find((known) => known === value) ?? 'all')}
              tabs={tabs.map((value) => ({
                value,
                label: value === 'needs_you' ? t('tab.needsYouCount', { count: list.waiting }) : t(`tab.${value}`),
              }))}
            />
          </div>
          <NotificationList rows={list.rows} actions={actions} sections />
          {pages > 1 && (
            <div className="border-t border-border px-5 py-3">
              <Pager
                page={list.page - 1}
                pages={pages}
                hrefFor={(to) => listHref(tab, to + 1)}
                renderLink={(href, { className, children }) => (
                  <Link href={href as Route} className={className}>
                    {children}
                  </Link>
                )}
                label={t('pages')}
                previousLabel={pager('previous')}
                nextLabel={pager('next')}
                status={pager('status', { page: list.page, pages })}
                summary={pager('summary', {
                  from: from + 1,
                  to: Math.min(from + PAGE_SIZE, list.total),
                  total: list.total,
                })}
              />
            </div>
          )}
        </Card>
        <HowWeTellYou {...choices} />
      </div>
    </>
  );
}
