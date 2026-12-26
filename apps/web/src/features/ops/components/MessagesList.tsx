// Notifications sent (AIV-P2-191), ported from A-Notify.dc.html. Deviations:
// - "Sent this week" counts messages written by hand and the people they reached; the app's own are not counted across
//   workspaces, and "Turned off" is not measured, so both read "not yet available".
// - Results count members only: a candidate's read of service news is not counted.
// - The message's text opens under its row; "Seen within 20 minutes" is not measured.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  buttonClassName,
  Button,
  Card,
  DataTable,
  FilterTabs,
  Note,
  Pager,
  PreviewConfirmCard,
  ValueBasis,
  type DataTableColumn,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import {
  composeHref,
  MESSAGE_FILTERS,
  messagesHref,
  type MessageRowView,
  type MessagesActions,
  type MessagesView,
} from '../domain/messages.ts';

const PAGE = 10;

function Figures({ week }: { week: MessagesView['week'] }) {
  const t = useTranslations('ops.messages.figures');
  const share = (part: number) => (week.sent ? t('percent', { value: part / week.sent }) : null);
  const figures = [
    ['sent', week.messages ? t('sentValue', { people: week.sent, messages: week.messages }) : null],
    ['seen', share(week.seen)],
    ['action', share(week.pressed)],
    ['off', null],
  ] as const;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {figures.map(([id, value]) => (
        <li key={id}>
          <Card>
            <p className="text-meta text-text-2">{t(id)}</p>
            <div className="flex flex-col gap-1">
              {value === null ? (
                <ValueBasis basis="not-available" label={t('notAvailable')} />
              ) : (
                <>
                  <span className="text-section font-bold text-text">{value}</span>
                  <ValueBasis basis="observed" label={t('observed')} />
                </>
              )}
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

type Row = MessageRowView & { onEnd: (row: MessageRowView) => void };

function Result({ row }: { row: Row }) {
  const t = useTranslations('ops.messages');
  if (row.status === 'planned') return t('status.planned');
  if (row.status === 'ended' && !row.sent) return t('status.ended');
  if (!row.sent) return t(row.status === 'sending' ? 'status.sending' : 'notAvailable');
  return (
    <span className="flex items-center gap-2">
      {t('saw', { seen: row.seen, sent: row.sent, pressed: row.pressed })}
      <ValueBasis basis="observed" label={t('figures.observed')} />
    </span>
  );
}

function RowActions({ row }: { row: Row }) {
  const t = useTranslations('ops.messages');
  return (
    <span className="flex items-center justify-end gap-2">
      {row.status === 'planned' && (
        <Link href={composeHref('edit', row.id) as Route} className={buttonClassName('secondary')}>
          {t('edit')}
        </Link>
      )}
      {(row.live || row.status === 'planned') && (
        <Button variant="secondary" aria-label={t('endNamed', { title: row.title })} onClick={() => row.onEnd(row)}>
          {t('end')}
        </Button>
      )}
      {row.status !== 'planned' && !row.live && (
        <Link href={composeHref('from', row.id) as Route} className={buttonClassName('secondary')}>
          {t('again')}
        </Link>
      )}
    </span>
  );
}

function Kind({ row }: { row: Row }) {
  return useTranslations('ops.messages')(`kind.${row.kind}`);
}
function To({ row }: { row: Row }) {
  const count = row.status === 'planned' ? row.expected : row.sent || row.expected;
  return useTranslations('ops.messages')('people', { count });
}
function When({ row }: { row: Row }) {
  const zone = zoneLabel(useTimeZone());
  return useTranslations('ops.messages')('at', { at: row.sendAt, zone });
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & {
  id: 'message' | 'kind' | 'to' | 'when' | 'result' | 'action';
})[] = [
  { id: 'message', cell: (row) => <span className="block max-w-64 truncate font-bold text-text">{row.title}</span> },
  { id: 'kind', nowrap: true, cell: (row) => <Kind row={row} /> },
  { id: 'to', nowrap: true, cell: (row) => <To row={row} /> },
  { id: 'when', nowrap: true, cell: (row) => <When row={row} /> },
  { id: 'result', nowrap: true, cell: (row) => <Result row={row} /> },
  { id: 'action', nowrap: true, actions: true, cell: (row) => <RowActions row={row} /> },
];

export function MessagesList({ view, actions }: { view: MessagesView; actions: MessagesActions }) {
  const t = useTranslations('ops.messages');
  const tp = useTranslations('pager');
  const tc = useTranslations('tableCards');
  const { rows, filter, page, total, week } = view;
  const pages = Math.ceil(total / PAGE);

  const columns: DataTableColumn<Row>[] = cells.map((cell) => ({ ...cell, header: t(`columns.${cell.id}`) }));
  const shown: Row[] = rows.map((row) => ({ ...row, onEnd: actions.onEnd }));
  return (
    <div className="flex flex-col gap-5">
      <Figures week={week} />
      {actions.error && <Note as="output" tone="err" lead={t(`errors.${actions.error}`)} />}
      <FilterTabs
        label={t('filterLabel')}
        value={filter}
        onValueChange={actions.onFilterChange}
        tabs={MESSAGE_FILTERS.map((id) => ({ value: id, label: t(`filters.${id}`) }))}
      />
      <p className="text-meta text-text-2">{t('countsOnly')}</p>
      <DataTable
        caption={t('caption')}
        columns={columns}
        rows={shown}
        getRowId={(row) => row.id}
        renderDetails={(row) => (
          <p className="text-body text-text">
            {t('detail', {
              body: row.body,
              where: t(`where.${row.kind}`),
              to: row.roles.map((role) => t(`role.${role}`)).join(', '),
              scope: t(`scope.${row.scope}`),
            })}
          </p>
        )}
        emptyMessage={t(filter === 'all' ? 'empty' : 'noMatch')}
        stackBelow={{
          title: 'message',
          action: 'action',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        footer={
          pages > 1 && (
            <Pager
              page={page - 1}
              pages={pages}
              hrefFor={(to) => messagesHref(filter, to + 1)}
              renderLink={(href, props) => <Link href={href as Route} {...props} />}
              summary={tp('summary', { from: (page - 1) * PAGE + 1, to: (page - 1) * PAGE + rows.length, total })}
              label={tp('label')}
              previousLabel={tp('previous')}
              nextLabel={tp('next')}
              status={tp('status', { page, pages })}
            />
          )
        }
      />
      <PreviewConfirmCard
        open={actions.ending !== null}
        onOpenChange={(open) => !open && actions.onCancelEnd()}
        title={t('endTitle', { title: actions.ending?.title ?? '' })}
        confirmLabel={t('end')}
        pendingLabel={t('ending')}
        cancelLabel={t('cancel')}
        closeLabel={t('cancel')}
        errorMessage={t('errors.failed')}
        onConfirm={actions.onConfirmEnd}
        onCancel={actions.onCancelEnd}
      >
        <p className="text-body text-text">{t('endConsequence')}</p>
      </PreviewConfirmCard>
    </div>
  );
}
