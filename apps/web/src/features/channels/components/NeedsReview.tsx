'use client';
// AIV-P2-168, AIV-P2-170: the job's Needs review list and the daily limit notice. Deviation: no artboard draws them
// (R-Intake.dc.html); the list is the app's list pattern, one-height rows, the shared Pager, 10 a page, and each change
// is previewed in a dialog.

import { useTranslations } from '@credalent/i18n/react';
import { Button, DataTable, Note, Pager, PreviewConfirmCard, RowActions, type DataTableColumn } from '@credalent/ui';
import { X } from 'lucide-react';
import { useRef } from 'react';
import { DAILY_CAP, REVIEW_PAGE_SIZE, type ChannelsController, type ReviewRow } from '../domain/channels.ts';

function reviewColumns(
  tr: ReturnType<typeof useTranslations<'channels.review'>>,
  name: (row: ReviewRow) => string,
  onDismiss: (row: ReviewRow) => void,
): DataTableColumn<ReviewRow>[] {
  return [
    {
      id: 'file',
      header: tr('file'),
      nowrap: true,
      cell: (row) => (
        <span className="block max-w-70 truncate" title={name(row)}>
          {name(row)}
        </span>
      ),
    },
    { id: 'channel', header: tr('channel'), nowrap: true, cell: (row) => tr(`channels.${row.channel}`) },
    { id: 'arrived', header: tr('arrived'), nowrap: true, cell: (row) => row.arrived },
    { id: 'reason', header: tr('reason'), nowrap: true, cell: (row) => tr(`reasons.${row.reason}`) },
    {
      id: 'actions',
      header: tr('actions'),
      actions: true,
      cell: (row) => (
        <RowActions
          actions={[
            {
              id: 'dismiss',
              label: tr('dismiss'),
              name: tr('dismissNamed', { name: name(row) }),
              icon: <X aria-hidden className="size-4" />,
              onClick: () => onDismiss(row),
            },
          ]}
        />
      ),
    },
  ];
}

export function NeedsReview({ view }: { view: ChannelsController }) {
  const t = useTranslations('channels');
  const tr = useTranslations('channels.review');
  const tp = useTranslations('pager');
  const heading = useRef<HTMLHeadingElement>(null);
  // A confirmed change takes away the row or button that opened its dialog: focus goes to the list's heading.
  const changed = useRef(false);
  const onCloseAutoFocus = (event: Event) => {
    if (!changed.current) return;
    changed.current = false;
    event.preventDefault();
    heading.current?.focus();
  };
  const { review } = view;
  const name = (row: ReviewRow) => row.fileName ?? tr('unnamed');
  const columns = reviewColumns(tr, name, review.onDismiss);
  return (
    <>
      {view.capReached && (
        <Note tone="warn" lead={tr('capLead')}>
          {tr('cap', { cap: DAILY_CAP })}
        </Note>
      )}
      {/* Nothing to review, nothing shown; a list that could not be read says so. */}
      {(review.rows === null || review.total > 0) && (
        <section aria-labelledby="needs-review" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 ref={heading} id="needs-review" tabIndex={-1} className="text-card text-text">
              {tr('title')}
            </h3>
            {review.addable > 0 && (
              <Button onClick={() => review.onAddingChange(true)}>{tr('add', { count: review.addable })}</Button>
            )}
          </div>
          {review.blockedByOff && <p className="text-meta text-text-2">{tr('turnOnToAdd')}</p>}
          <DataTable
            caption={tr('title')}
            columns={columns}
            rows={review.rows ?? []}
            getRowId={(row) => row.id}
            emptyMessage={tr('empty')}
            {...(review.rows === null && {
              error: { message: tr('loadFailed'), retryLabel: tr('retry'), onRetry: review.onRetry },
            })}
            footer={
              <Pager
                page={review.page}
                pages={review.pages}
                onPage={review.onPage}
                summary={tp('summary', {
                  from: review.page * REVIEW_PAGE_SIZE + 1,
                  to: Math.min(review.total, (review.page + 1) * REVIEW_PAGE_SIZE),
                  total: review.total,
                })}
                label={tr('pages')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page: review.page + 1, pages: review.pages })}
              />
            }
          />
        </section>
      )}
      <PreviewConfirmCard
        title={tr('addTitle', { count: review.addable })}
        open={review.adding}
        onOpenChange={review.onAddingChange}
        onCloseAutoFocus={onCloseAutoFocus}
        closeLabel={t('close')}
        consequence={tr('addConsequence', { count: review.addable })}
        confirmLabel={tr('confirmAdd', { count: review.addable })}
        pendingLabel={tr('adding')}
        cancelLabel={t('cancel')}
        errorMessage={tr('failed')}
        onConfirm={async () => {
          await review.onConfirmAdd();
          changed.current = true;
        }}
        onCancel={() => {}}
      />
      <PreviewConfirmCard
        title={tr('dismissTitle', { name: review.dismissing ? name(review.dismissing) : '' })}
        open={review.dismissing !== null}
        onOpenChange={(open) => {
          if (!open) review.onDismissClose();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        closeLabel={t('close')}
        consequence={tr('dismissConsequence')}
        confirmLabel={tr('dismiss')}
        pendingLabel={tr('dismissing')}
        cancelLabel={t('cancel')}
        errorMessage={tr('failed')}
        onConfirm={async () => {
          await review.onConfirmDismiss();
          changed.current = true;
        }}
        onCancel={() => {}}
      />
    </>
  );
}
