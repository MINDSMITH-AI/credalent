'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Button,
  Chip,
  DataTable,
  Dialog,
  DialogFooter,
  Field,
  Pager,
  RowActions,
  Select,
  Textarea,
  type DataTableColumn,
} from '@credalent/ui';
import { Check, Merge, X } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { FormEvent } from 'react';
import { skillApproveHref } from '../domain/masterData.ts';
import type { ProposalRow, ReviewView } from '../domain/skillReview.ts';
import { RefusalText } from './CatalogueFormParts.tsx';

/*
 * The skills review queue (AIV-P1-558): every proposal made from a job description, with the excerpt it rests on and
 * the nearest existing skills. Nothing here is a skill until an operator approves it. Approve opens the Add
 * skill form on the proposal (a skill needs five level descriptions, so a page, not a dialog); Merge and Reject are two
 * short fields each, so dialogs by the Forms rule. No artboard draws this page yet.
 */

/** A refusal in words; a proposal already decided is the queue's own line, not "no longer in the draft". */
function Refusal({ view }: { view: ReviewView }) {
  const t = useTranslations('ops.catalogue.review');
  const error = view.error;
  if (!error) return null;
  return error.error === 'not_found' ? t('gone') : <RefusalText error={error} />;
}

function DecisionDialog({ view, asks }: { view: ReviewView; asks: boolean }) {
  const t = useTranslations('ops.catalogue.review');
  const ta = useTranslations('ops.secondPerson.ask');
  const { dialog } = view;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void view.onSave();
  };
  const reasonRefused = view.error?.field === 'reason';
  const keyRefused = view.error?.error === 'invalid' && view.error.field === 'key';
  return (
    <Dialog
      open={dialog !== null}
      onOpenChange={(open) => !open && view.onClose()}
      title={dialog ? t(`${dialog.kind}.title`, { name: dialog.name }) : ''}
      closeLabel={t('close')}
    >
      {dialog && (
        <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
          {dialog.kind === 'merge' && (
            <Field label={t('merge.into')} help={t('merge.help')} error={keyRefused ? t('merge.choose') : undefined}>
              {(control) => (
                <Select
                  {...control}
                  value={dialog.skillKey}
                  onChange={(event) => view.onChange({ skillKey: event.target.value })}
                >
                  <option value="" disabled>
                    {t('merge.pick')}
                  </option>
                  {view.targets.map((target) => (
                    <option key={target.key} value={target.key}>
                      {target.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label={t('reason')} help={t('reasonHint')} error={reasonRefused ? t('reasonProblem') : undefined}>
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                maxLength={500}
                value={dialog.reason}
                onChange={(event) => view.onChange({ reason: event.target.value })}
              />
            )}
          </Field>
          <DialogFooter
            cancel={<Button onClick={view.onClose}>{t('cancel')}</Button>}
            main={
              <Button type="submit" variant="primary" disabled={view.pending}>
                {asks && dialog.kind === 'merge'
                  ? view.pending
                    ? ta('asking')
                    : ta('merge')
                  : view.pending
                    ? t('saving')
                    : t(`${dialog.kind}.save`)}
              </Button>
            }
          >
            {view.error && !reasonRefused && !keyRefused && (
              <div role="alert" className="w-full text-body font-bold text-err-text">
                <Refusal view={view} />
              </div>
            )}
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}

const none = (text: string) => <span className="text-text-2">{text}</span>;

const queueColumns = (
  t: ReturnType<typeof useTranslations<'ops.catalogue.review'>>,
  tc: ReturnType<typeof useTranslations<'ops.catalogue.skills.form.categories'>>,
  zone: string,
  onOpen: ReviewView['onOpen'],
): DataTableColumn<ProposalRow>[] => [
  { id: 'name', header: t('columns.name'), cell: (row) => <span className="font-bold text-text">{row.name}</span> },
  {
    id: 'excerpt',
    header: t('columns.excerpt'),
    // One line, so every row is one height; the whole excerpt is on hover and on the Approve form.
    cell: (row) =>
      row.excerpt ? (
        <span className="block max-w-xs truncate text-text-2" title={row.excerpt}>
          {row.excerpt}
        </span>
      ) : (
        none(t('noExcerpt'))
      ),
  },
  {
    id: 'nearest',
    header: t('columns.nearest'),
    cell: (row) =>
      row.nearest.length ? (
        <span className="flex flex-wrap gap-1">
          {row.nearest.map((n) => (
            <Chip key={n.key}>{n.name}</Chip>
          ))}
        </span>
      ) : (
        none(t('noNearest'))
      ),
  },
  {
    id: 'category',
    header: t('columns.category'),
    nowrap: true,
    cell: (row) => (row.categoryGuess ? tc(row.categoryGuess) : none(t('noGuess'))),
  },
  {
    id: 'proposed',
    header: t('columns.proposed', { timeZone: zone }),
    nowrap: true,
    cell: (row) => t('proposedAt', { at: row.proposedAt }),
  },
  {
    id: 'actions',
    header: t('columns.actions'),
    actions: true,
    cell: (row) => (
      <RowActions
        actions={[
          {
            id: 'reject',
            label: t('reject.label'),
            name: t('reject.action', { name: row.name }),
            icon: <X aria-hidden="true" className="size-4" />,
            onClick: () => onOpen('reject', row),
          },
          {
            id: 'merge',
            label: t('merge.label'),
            name: t('merge.action', { name: row.name }),
            icon: <Merge aria-hidden="true" className="size-4" />,
            onClick: () => onOpen('merge', row),
          },
          {
            id: 'approve',
            label: t('approve.label'),
            name: t('approve.action', { name: row.name }),
            icon: <Check aria-hidden="true" className="size-4" />,
            link: <Link href={skillApproveHref(row.id) as Route} />,
          },
        ]}
      />
    ),
  },
];

/**
 * The pending proposals as the console's table: one row each, three icon decisions, 10 a page (AIV-P1-727), drawn
 * Reject, Merge, Approve: the dismissive one first, each opening its form before anything changes (AIV-P2-248). Reject is
 * the cross, not a bin: a rejected proposal is kept, so its name stays quiet for 90 days.
 */
export function SkillReviewQueue({
  view,
  readOnly = false,
  asks = false,
}: {
  view: ReviewView;
  readOnly?: boolean;
  /** A merge publishes master data, which the operator's role may only ask a second person for. */
  asks?: boolean;
}) {
  const t = useTranslations('ops.catalogue.review');
  const tc = useTranslations('ops.catalogue.skills.form.categories');
  const tt = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const zone = zoneLabel(useTimeZone());
  // A role that may only read master data sees the queue without Approve, Merge and Reject (they answer 403).
  const columns = queueColumns(t, tc, zone, view.onOpen).filter((column) => !readOnly || column.id !== 'actions');
  return (
    <>
      <DataTable
        fill
        caption={t('caption')}
        columns={columns}
        rows={view.rows}
        getRowId={(row) => row.id}
        emptyMessage={t('empty')}
        stackBelow={{
          title: 'name',
          action: 'actions',
          sortLabel: tt('sortLabel'),
          ascendingLabel: tt('ascending'),
          descendingLabel: tt('descending'),
        }}
        footer={
          view.total > 0 && (
            <Pager
              page={view.page}
              pages={view.pageCount}
              onPage={view.onPage}
              summary={tp('summary', { from: view.from, to: view.to, total: view.total })}
              label={tp('label')}
              previousLabel={tp('previous')}
              nextLabel={tp('next')}
              status={tp('status', { page: view.page + 1, pages: view.pageCount })}
            />
          )
        }
      />
      <DecisionDialog view={view} asks={asks} />
    </>
  );
}
