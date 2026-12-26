// The top bar's bell and its panel (R-Bell, AIV-P2-180). Deviations from the artboard, besides the rows' (see
// NotificationList.tsx):
// - The panel is the shared side dialog: the window's full height (not under the top bar) and 448 px wide, not 470.
// - The number is in the theme's error colour, not the artboard's raw red.
import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Dialog, SegmentedControl } from '@credalent/ui';
import { ArrowRight, Bell, Settings } from 'lucide-react';
import Link from 'next/link';
import { tabs, type BellView } from '../domain/notifications.ts';
import { NotificationList, NotificationStatus } from './NotificationList.tsx';

export function NotificationBell({ view }: { view: BellView }) {
  const t = useTranslations('bell');
  const { waiting, list } = view;
  return (
    <Dialog
      side
      title={t('title')}
      closeLabel={t('close')}
      open={view.open}
      onOpenChange={view.onOpenChange}
      trigger={
        <Button
          variant="ghost"
          size="iconOnly"
          className="relative shrink-0"
          aria-label={waiting ? t('bellWaiting', { count: waiting }) : t('title')}
        >
          <Bell aria-hidden="true" className="size-5" />
          {!!waiting && (
            <span
              aria-hidden="true"
              className="absolute end-0.5 top-0.5 grid h-4.75 min-w-4.75 place-items-center rounded-full bg-err-text px-1.25 text-meta leading-none font-bold text-surface tabular-nums ring-2 ring-surface"
            >
              {waiting > 99 ? '99+' : waiting}
            </span>
          )}
        </Button>
      }
    >
      <div className="-mx-8">
        <div className="flex flex-col items-start gap-3 px-5 pb-4">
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
          <div className="flex w-full items-center justify-between">
            <Button variant="ghost" disabled={view.busy || !list || list === 'error'} onClick={view.onMarkAll}>
              {t('markAll')}
            </Button>
            <Link
              href="/app/notifications#choices-title"
              aria-label={t('settings')}
              onClick={() => view.onOpenChange(false)}
              className={buttonClassName('ghost', 'iconOnly')}
            >
              <Settings aria-hidden="true" className="size-4.5" />
            </Link>
          </div>
        </div>
        {list && list !== 'error' ? (
          <NotificationList rows={list.rows} actions={view} />
        ) : (
          <NotificationStatus failed={list === 'error'} onRetry={view.onRetry} />
        )}
        <div className="flex justify-center border-t border-border px-5 py-2">
          <Link
            href="/app/notifications"
            onClick={() => view.onOpenChange(false)}
            className="inline-flex min-h-11 items-center gap-1.5 text-label font-bold text-action-text hover:underline"
          >
            {t('seeAll')}
            <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Link>
        </div>
      </div>
    </Dialog>
  );
}
