'use client';

import { useTranslations } from '@credalent/i18n/react';
import { BulkActionBar, Button, PreviewConfirmCard, SuccessBanner } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { Fragment } from 'react';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { MAX_MOVE, MOVES, type InboxBulkView, type Move } from '../domain/bulk.ts';
import type { InboxRow } from '../domain/inbox.ts';

// AIV-P1-465 deviation: no artboard draws Remove from job or Restore to job here; placed as the ticket says until the canvas does.
// AIV-P1-023: the Inbox artboard's bulk bar and its preview. Deviations, each for a ticket or a rule:
// - no "Request evidence" in the bar: its preview and send are AIV-P1-038/039 (the ticket's "Not in this ticket");
// - the bar sits after the list, not in the table card's header strip: the shared BulkActionBar is a card of its own
//   that sticks to the foot of the window, as on the ranking, so ticking a row never moves the list; the preview is
//   the shared PreviewConfirmCard dialog, listing everyone it moves
//   (the artboard draws it inline; every table and bulk action opens a dialog, owner, 18 Dec 2026);
// - no per-row action buttons: a single row is acted on by selecting it, through the same bar and preview;
// - a person in several jobs is assessed fully for their best-fit job only and may stay in the Inbox under another
//   (the owner's decision on #87); saved for later takes every new application of theirs.

/** The outcome of the last confirmed move and the open preview. */
export function InboxBulk({ bulk }: { bulk: InboxBulkView }) {
  const t = useTranslations('inbox.bulk');
  const tConfirm = useTranslations('mcp.confirm');
  const close = useTranslations('inbox')('close');
  const { preview, done } = bulk;
  return (
    <>
      <SuccessBanner>
        {done && (
          <>
            {done.skipped.length === 0
              ? t(`done.${done.to}`, { count: done.done })
              : t('done.some', { done: done.done, total: done.total })}
            {done.skipped.map((s) => ` ${t(`done.${s.reason}`, { name: s.name ?? t('unnamed') })}`).join('')}
            {done.jobs.map((job) => (
              <Fragment key={job.id}>
                {' '}
                {/* jobPageHref builds the path from the job id, which typed routes cannot check. */}
                <Link href={jobPageHref(job.id, 'candidates') as Route} className="underline underline-offset-3">
                  {t('done.seeThem', { title: job.title })}
                </Link>
              </Fragment>
            ))}
          </>
        )}
      </SuccessBanner>
      {preview && (
        <PreviewConfirmCard
          key={bulk.opened}
          open
          onOpenChange={() => {}}
          closeLabel={close}
          title={t(`preview.${preview.to}`, { count: preview.people.length })}
          consequence={tConfirm('nothingChanges')}
          confirmLabel={t(`actions.${preview.to}`)}
          pendingLabel={t('preview.pending')}
          cancelLabel={t('preview.cancel')}
          errorMessage={t('preview.failed')}
          onConfirm={bulk.onConfirm}
          onCancel={bulk.onCancel}
        >
          <ul className="flex flex-col divide-y divide-border">
            {preview.people.map((person) => (
              <li key={person.id} className="py-2">
                <span className="block font-bold">{person.name ?? t('unnamed')}</span>
                <span className="block text-meta text-text-2">{person.jobTitle}</span>
              </li>
            ))}
          </ul>
        </PreviewConfirmCard>
      )}
    </>
  );
}

/** The bar while people are selected, after the list: it sticks to the foot of the window, so the list never moves. */
export function InboxBulkBar({ bulk, shown }: { bulk: InboxBulkView; shown: readonly string[] }) {
  // Ticks last across pages (AIV-P1-692): say how many of them are not on screen before anyone acts on them.
  const hidden = bulk.selectedIds.filter((id) => !shown.includes(id)).length;
  const t = useTranslations('inbox.bulk');
  const tRemove = useTranslations('removeFromJob');
  const { onRemove } = bulk;
  return (
    <BulkActionBar<{ to: Move | 'remove'; ids: readonly string[] }>
      label={t('label')}
      selectedIds={bulk.selectedIds}
      selectedLabel={
        hidden > 0
          ? t('selectedAcross', { count: bulk.selectedIds.length, hidden })
          : t('selected', { count: bulk.selectedIds.length })
      }
      actions={[
        ...MOVES.map((to) => ({
          id: to,
          label: bulk.tooMany(to) ? t('tooMany', { max: MAX_MOVE }) : t(`actions.${to}`),
          disabled: bulk.tooMany(to),
          preview: (ids: readonly string[]) => ({ to, ids }),
        })),
        // AIV-P1-465: the application on the job each row shows; the app renders its preview with the reason.
        ...(onRemove
          ? [
              {
                id: 'remove',
                label: bulk.selectedIds.length > MAX_MOVE ? t('tooMany', { max: MAX_MOVE }) : tRemove('action'),
                disabled: bulk.selectedIds.length > MAX_MOVE,
                preview: (ids: readonly string[]) => ({ to: 'remove' as const, ids }),
              },
            ]
          : []),
      ]}
      onPreview={({ to, ids }) => (to === 'remove' ? onRemove?.(ids) : bulk.onPreview(to, ids))}
    />
  );
}

/**
 * "Assess all N" (R-Inbox's header button): opens the bulk preview for the people the view shows, up to the bulk limit,
 * less those whose CV could not be read (AIV-P1-776). It moves nobody: Confirm in the preview does, and everyone is
 * listed first (AGENTS.md 1.5).
 */
export function AssessAll({ rows: shown, bulk }: { rows: readonly InboxRow[]; bulk: InboxBulkView }) {
  const t = useTranslations('inbox.bulk');
  const rows = shown.filter((row) => !(row.cv?.status === 'needs_look' && row.cv.unreadable));
  if (rows.length === 0) return null;
  const tooMany = rows.length > MAX_MOVE;
  return (
    <Button
      variant="primary"
      disabled={tooMany}
      onClick={() =>
        bulk.onPreview(
          'assessing',
          rows.map((row) => row.personId),
        )
      }
    >
      {tooMany ? t('tooMany', { max: MAX_MOVE }) : t('assessAll', { count: rows.length })}
    </Button>
  );
}
