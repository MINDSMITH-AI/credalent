// The rows the bell and the page share (R-Bell, R-Notify). Deviations from the artboards, listed once for both:
// - A row's action is a text link, not a button: a column of buttons outweighed the news, and one primary button per
//   view (DESIGN.md). It keeps its 44 px target.
// - "Support replied" has a brand tile, not the assistant's violet, which is the assistant's alone (DESIGN.md).
// - "Support replied" quotes no message text and "New: skills in the scoring guide" (operator messages) is not shown:
//   a notification stores ids only (ADR-028 point 5); operator messages arrive with AIV-P2-190.
// - Lines name the job (and the candidate) only: the score, round, weekday and read-counts the artboard draws are not
//   in the notification.
// - A row whose work was done elsewhere says "Done" (AIV-P2-180); the artboard draws no such state.
// - The clear button is 44 px, not 32 px (DESIGN.md target size), and a new row also says "New" to a screen reader.
// - "Cleared" with "Undo" sits above the rows, where it is in view however long the list is.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Chip, Empty, Tile, type TileTone } from '@credalent/ui';
import { Briefcase, Calendar, Check, Clock, LifeBuoy, Mail, Megaphone, Send, Upload, X } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ComponentType } from 'react';
import type { NotificationActions, NotificationView, RowIcon } from '../domain/notifications.ts';

const icons: Record<RowIcon, [ComponentType<{ className?: string }>, TileTone]> = {
  proof: [Send, 'ok'],
  approved: [Check, 'brand'],
  clock: [Clock, 'warn'],
  cv: [Upload, 'brand'],
  interview: [Calendar, 'brand'],
  email: [Mail, 'err'],
  news: [Megaphone, 'brand'],
  support: [LifeBuoy, 'brand'],
};

const eyebrow = 'border-t border-border px-5 pt-4 pb-3 text-meta font-bold text-text-3 uppercase';

function Row({ row, actions }: { row: NotificationView; actions: NotificationActions }) {
  const t = useTranslations('bell');
  const [Icon, tone] = icons[row.icon] ?? [Briefcase, 'brand'];
  return (
    <li
      data-new={row.isNew || undefined}
      className="relative grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-start gap-4 border-t border-border px-5 py-4 data-new:bg-brand-subtle"
    >
      {row.isNew && <span aria-hidden="true" className="absolute start-2 top-8 size-1.75 rounded-full bg-brand" />}
      <Tile tone={tone} className={row.isNew && tone === 'brand' ? 'bg-surface' : ''}>
        <Icon className="size-4.5" />
      </Tile>
      <div className="min-w-0">
        <p className="text-body font-bold text-text">
          {row.isNew && <span className="sr-only">{t('new')} </span>}
          {row.title}
        </p>
        <p className="mt-1 text-body text-text-2">{row.line}</p>
        <div className="-mb-3 flex flex-wrap items-center gap-x-3">
          <Link
            href={row.action.href as Route}
            onClick={() => actions.onOpen(row.id)}
            className="inline-flex min-h-11 items-center text-label font-bold text-action-text hover:underline"
          >
            {row.action.label}
          </Link>
          <span className="text-meta text-text-3">{row.age}</span>
          {row.done && (
            <Chip tone="ok" icon={<Check className="size-3.5" aria-hidden="true" />}>
              {t('done')}
            </Chip>
          )}
        </div>
      </div>
      <Button
        variant="ghost"
        size="iconOnly"
        aria-label={t('clear', { title: row.title })}
        disabled={actions.busy}
        onClick={() => actions.onClear(row.id)}
      >
        <X aria-hidden="true" className="size-4" />
      </Button>
    </li>
  );
}

export type NotificationListProps = {
  rows: NotificationView[];
  actions: NotificationActions;
  /** The page also sets the rows older than yesterday apart ("Earlier this week"). */
  sections?: boolean;
};

export function NotificationList({ rows, actions, sections = false }: NotificationListProps) {
  const t = useTranslations('bell');
  // The page's sections sit under its H1, the panel's under its own title.
  const Heading = sections ? 'h2' : 'h3';
  const recent = sections ? rows.filter((r) => r.when === 'recent') : rows;
  const groups = [
    ['needsYou', recent.filter((r) => r.group === 'needs_you')],
    ['goodToKnow', recent.filter((r) => r.group === 'good_to_know')],
    ['earlierThisWeek', sections ? rows.filter((r) => r.when === 'week') : []],
    ['earlier', sections ? rows.filter((r) => r.when === 'older') : []],
  ] as const;
  return (
    <>
      {actions.failed && (
        <p role="alert" className="mx-5 my-3 text-body text-err-text">
          {t('failed')}
        </p>
      )}
      {actions.cleared && (
        <div className="mx-5 my-3 flex items-center justify-between gap-3 rounded-control bg-panel px-4 py-1 text-on-panel">
          <output>{t('cleared')}</output>
          {/* The cleared row's own button is gone, so the keyboard lands on the way back. */}
          <button
            type="button"
            ref={(undo) => {
              if (document.activeElement === document.body) undo?.focus();
            }}
            onClick={actions.onUndo}
            className="min-h-11 cursor-pointer px-2 font-bold text-brand-mint underline"
          >
            {t('undo')}
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        <Empty
          level={sections ? 2 : 3}
          tile={
            <Tile tone="ok">
              <Check className="size-4.5" />
            </Tile>
          }
          title={t('emptyTitle')}
        >
          {t('emptyBody')}
        </Empty>
      ) : (
        groups.map(
          ([name, inGroup]) =>
            inGroup.length > 0 && (
              <section key={name} aria-label={t(name)}>
                <Heading className={eyebrow}>{t(name)}</Heading>
                <ul>
                  {inGroup.map((row) => (
                    <Row key={row.id} row={row} actions={actions} />
                  ))}
                </ul>
              </section>
            ),
        )
      )}
    </>
  );
}

/** A read that is under way or that failed: a placeholder or "Try again", never an empty list or a zero. */
export function NotificationStatus({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const t = useTranslations('bell');
  return failed ? (
    <Empty
      title={t('errorTitle')}
      error={{ icon: <X className="size-4.5" />, retryLabel: t('retry'), onRetry, lost: t('errorLost') }}
    />
  ) : (
    <Empty title={t('loading')} loading />
  );
}
