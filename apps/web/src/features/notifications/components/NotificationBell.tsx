// The top bar's bell and its panel (R-Bell, AIV-P2-180). Deviations from the artboard, besides the rows' (see
// NotificationList.tsx):
// - The panel is the shared side dialog: the window's full height (not under the top bar) and 448 px wide, not 470.
// - "Mark all as read" is at the panel's foot, always in view, not beside the title: the rows start higher.
// - The number is in the theme's error colour, not the artboard's raw red.
import { useTranslations } from '@credalent/i18n/react';
import { BellButton, Button, buttonClassName, Dialog, SegmentedControl } from '@credalent/ui';
import { ArrowRight, Settings } from 'lucide-react';
import Link from 'next/link';
import { tabs, type BellView } from '../domain/notifications.ts';
import { NotificationList, NotificationStatus } from './NotificationList.tsx';

export function NotificationBell({ view }: { view: BellView }) {
  const t = useTranslations('bell');
  const { waiting, list } = view;
  return (
    <Dialog
      side
      flush
      title={t('title')}
      closeLabel={t('close')}
      open={view.open}
      onOpenChange={view.onOpenChange}
      trigger={<BellButton label={waiting ? t('bellWaiting', { count: waiting }) : t('title')} count={waiting} />}
    >
      <>
        <div className="flex items-center justify-between gap-2 px-5 pb-4">
          <SegmentedControl
            legend={<span className="sr-only">{t('show')}</span>}
            value={view.tab}
            onValueChange={(value) => view.onTabChange(tabs.find((tab) => tab === value) ?? 'all')}
            options={tabs.map((tab) => ({
              value: tab,
              label:
                tab === 'needs_you' && waiting !== null ? t('tab.needsYouCount', { count: waiting }) : t(`tab.${tab}`),
            }))}
          />
          <Link
            href="/app/notifications#choices-title"
            aria-label={t('settings')}
            onClick={() => view.onOpenChange(false)}
            className={buttonClassName('ghost', 'iconOnly')}
          >
            <Settings aria-hidden="true" className="size-4.5" />
          </Link>
        </div>
        {list && list !== 'error' ? (
          <NotificationList rows={list.rows} actions={view} />
        ) : (
          <NotificationStatus failed={list === 'error'} onRetry={view.onRetry} />
        )}
        {/* In view however long the list is; on a short window (200% zoom) it scrolls with it, as DialogFooter does. */}
        <div className="bottom-0 z-10 flex flex-wrap items-center justify-between border-t border-border bg-surface-raised px-5 py-2 [@media(min-height:40rem)]:sticky">
          <Button
            variant="ghost"
            className="-ms-4"
            disabled={view.busy || !list || list === 'error'}
            onClick={view.onMarkAll}
          >
            {t('markAll')}
          </Button>
          <Link
            href="/app/notifications"
            onClick={() => view.onOpenChange(false)}
            className="inline-flex min-h-11 items-center gap-2 text-label font-bold text-action-text hover:underline"
          >
            {t('seeAll')}
            <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Link>
        </div>
      </>
    </Dialog>
  );
}
