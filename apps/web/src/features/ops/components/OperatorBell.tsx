// The operator console's bell and its panel (AIV-P2-230, AIV-P2-231). The A-* artboards draw the
// button in the top bar and no panel. The button differs from them: it opens the panel (theirs links to Support), its
// label says how many things need the person (theirs "3 new"), and its badge is the shared one's token, not a raw red.
// The panel follows R-Bell, the recruiter's, with these differences:
// - No tabs, "mark all", clear or settings page: "Needs you" is what waits now, for everyone, and goes when it is handled.
// - A whole row is the link: the bell only opens pages, so a row has no button.
// - The one setting, the email switch, is at the panel's foot.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { BellButton, Checkbox, Dialog, Empty, Tile, type TileTone } from '@credalent/ui';
import {
  BookOpen,
  Building2,
  Check,
  Clock,
  CreditCard,
  Flag,
  Gift,
  Gauge,
  KeyRound,
  LifeBuoy,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ComponentType } from 'react';
import type { BellRow, OperatorBellView } from '../domain/bell.ts';

const icons: Record<BellRow['kind'], [ComponentType<{ className?: string }>, TileTone]> = {
  approval: [Building2, 'warn'],
  second_ok: [UserCheck, 'warn'],
  support: [LifeBuoy, 'warn'],
  listing: [Flag, 'warn'],
  skills: [BookOpen, 'warn'],
  subscription: [CreditCard, 'brand'],
  plus: [Gift, 'brand'],
  trial: [Clock, 'brand'],
  master_data: [BookOpen, 'brand'],
  evaluation: [Gauge, 'brand'],
  team: [Users, 'brand'],
  support_access: [KeyRound, 'brand'],
};

const eyebrow = 'border-t border-border px-5 pt-3.5 pb-2.5 text-meta font-bold text-text-3 uppercase';
const rowLink =
  'relative grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-start gap-3.5 border-t border-border px-5 py-4 hover:bg-surface-subtle data-new:bg-brand-subtle';

export function OperatorBell({ view }: { view: OperatorBellView }) {
  const t = useTranslations('ops.bell');
  const timeZone = useTimeZone();
  const { count, panel } = view;
  const close = () => view.onOpenChange(false);
  const rows = (list: BellRow[]) =>
    list.map((row) => {
      const [Icon, tone] = icons[row.kind];
      return (
        <li key={row.key}>
          <Link href={row.href as Route} onClick={close} data-new={row.isNew || undefined} className={rowLink}>
            <Tile tone={tone}>
              <Icon className="size-4.5" />
            </Tile>
            <span className="min-w-0">
              <span className="block text-body font-bold text-text">
                {row.isNew && <span className="sr-only">{t('new')} </span>}
                {row.title}
              </span>
              {row.line && <span className="mt-0.5 block text-body break-words text-text-2">{row.line}</span>}
            </span>
            <span className="text-meta text-text-3">{row.age}</span>
          </Link>
        </li>
      );
    });
  return (
    <Dialog
      side
      title={t('title')}
      closeLabel={t('close')}
      open={view.open}
      onOpenChange={view.onOpenChange}
      trigger={
        <BellButton
          label={t(count?.partial ? 'labelPartial' : 'label', { count: count?.waiting ?? 0 })}
          count={count?.waiting ?? null}
        />
      }
    >
      <div className="-mx-8">
        {panel === null && <Empty title={t('loading')} loading />}
        {panel === 'error' && (
          <Empty
            title={t('errorTitle')}
            error={{
              icon: <X className="size-4.5" />,
              retryLabel: t('retry'),
              onRetry: view.onRetry,
              lost: t('errorLost'),
            }}
          />
        )}
        {panel && panel !== 'error' && (
          <>
            {panel.unread.length > 0 && (
              <div role="alert" className="px-5 pb-4 text-body text-err-text">
                {panel.unread.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            )}
            {panel.needs.length > 0 && (
              <section aria-label={t('needsYou')}>
                <h3 className={eyebrow}>{t('needsYou')}</h3>
                <ul>
                  {rows(panel.needs)}
                  {panel.more.map(({ kind, count: left, href }) => (
                    <li key={kind} className="border-t border-border px-5">
                      <Link
                        href={href as Route}
                        onClick={close}
                        className="inline-flex min-h-11 items-center text-label font-bold text-action-text hover:underline"
                      >
                        {t('more', { count: left, source: t(`source.${kind}`) })}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {panel.news.length > 0 && (
              <section aria-label={t('goodToKnow')}>
                <h3 className={eyebrow}>{t('goodToKnow')}</h3>
                <ul>{rows(panel.news)}</ul>
              </section>
            )}
            {!panel.needs.length && !panel.news.length && !panel.unread.length && (
              <Empty
                level={3}
                tile={
                  <Tile tone="ok">
                    <Check className="size-4.5" />
                  </Tile>
                }
                title={t('emptyTitle')}
              >
                {t('emptyBody')}
              </Empty>
            )}
            <div className="border-t border-border px-5 py-3">
              <Checkbox
                label={t('email')}
                aria-describedby="bell-email-line"
                checked={panel.email}
                disabled={view.emailPending}
                onChange={(event) => view.onEmail(event.target.checked)}
              />
              <p id="bell-email-line" className="text-meta text-text-2">
                {t('emailLine', { zone: zoneLabel(timeZone) })}
              </p>
              {view.emailFailed && (
                <p role="alert" className="mt-1 text-body text-err-text">
                  {t('emailFailed')}
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
