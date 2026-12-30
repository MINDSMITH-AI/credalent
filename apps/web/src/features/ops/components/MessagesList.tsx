// Notifications sent (AIV-P2-191), ported from A-Notify.dc.html. Deviations:
// - "Sent this week" counts messages written by hand and the people they reached; the app's own are not counted across
//   workspaces, so there is no "5 by hand, 407 automatic" line.
// - "Turned off" and its "most often" line are not measured: "not yet available". So is "half within 20 minutes".
// - A row is one line (AGENTS.md 4) and fits a 1280 px window: "Where", who it is for by role, and the seen and pressed
//   figures with their bar are behind the row's arrow. "Where" has no phone (AIV-P2-195).
// - "4 approved" and "19 opened it" are one figure, how many pressed the button.
// - Fewer than 5 people: "too few to show" instead of what they did.
// - A live message's row reads its seen figure, not a "live" chip; "Live now" is the filter.
// - The actions are icons with tooltips, as in the other console tables.
// - The page head's breadcrumb "Messages / Notifications" is left out, as on the other console pages.
// - "Write a message" is in the page's bottom bar, not in the header (DESIGN.md "List pages", AIV-P1-765).
// - On a company's Messages tab (AIV-P2-245, on no artboard) the week's figures are left out, as they are everyone's,
//   and a "Sent to" column says whether it went to all companies or to this one.
import { useFormatter, useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Card,
  Chip,
  DataTable,
  FilterTabs,
  Note,
  Pager,
  PreviewConfirmCard,
  RowActions,
  ValueBasis,
  type ChipTone,
  type DataTableColumn,
  type RowAction,
} from '@credalent/ui';
import { Check, CircleStop, Clock, PauseCircle, Pencil, Send, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState } from 'react';
import {
  composeHref,
  MESSAGE_FILTERS,
  messagesHref,
  type MessageRowView,
  type MessagesActions,
  type MessagesView,
} from '../domain/messages.ts';
import { detailsColumn } from './AuditLog.tsx';
import { KindChip } from './KindChip.tsx';

const PAGE = 10;

function Figures({ week }: { week: NonNullable<MessagesView['week']> }) {
  const t = useTranslations('ops.messages.figures');
  const share = (part: number | null) =>
    week.counted && part !== null ? t('percent', { value: part / week.counted }) : null;
  const figures = [
    ['sent', week.messages ? t('sentValue', { people: week.sent }) : null],
    ['seen', share(week.seen)],
    ['action', share(week.pressed)],
    ['off', null],
  ] as const;
  // A share of fewer than five people would point at them.
  const withheld = (id: string) => (id === 'seen' || id === 'action') && week.sent > 0 && week.seen === null;
  return (
    <div className="flex flex-col gap-2">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {figures.map(([id, value]) => (
          <li key={id}>
            <Card className="h-full">
              <p className="text-meta text-text-2">{t(id)}</p>
              <div className="flex flex-col gap-1">
                {value === null ? (
                  <ValueBasis basis="not-available" label={t(withheld(id) ? 'tooFew' : 'notAvailable')} />
                ) : (
                  <>
                    <span className="text-section font-bold text-text">{value}</span>
                    {id === 'sent' && (
                      <span className="text-meta text-text-2">{t('sentBy', { messages: week.messages })}</span>
                    )}
                    <ValueBasis basis="observed" label={t('observed')} />
                  </>
                )}
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-meta text-text-2">{t('smallLeftOut')}</p>
    </div>
  );
}

type Row = MessageRowView & { onEnd: (row: MessageRowView) => void };

const STATES: Record<MessageRowView['status'], [LucideIcon, ChipTone]> = {
  planned: [Clock, 'info'],
  held: [PauseCircle, 'warn'],
  sending: [Send, 'info'],
  sent: [Check, 'ok'],
  ended: [CircleStop, 'neutral'],
  gave_up: [TriangleAlert, 'err'],
};

function Status({ row }: { row: Row }) {
  const t = useTranslations('ops.messages');
  const [Icon, tone] = STATES[row.status];
  return (
    <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
      {t(`status.${row.status}`)}
    </Chip>
  );
}

const icon = (Icon: LucideIcon) => <Icon aria-hidden="true" className="size-4" />;

function Actions({ row }: { row: Row }) {
  const t = useTranslations('ops.messages');
  // Held part way it can only be ended, then sent again.
  const waiting = row.status === 'planned' || (row.status === 'held' && !row.sent);
  const actions: RowAction[] = [];
  if (waiting)
    actions.push({
      id: 'edit',
      label: t('edit'),
      name: t('editNamed', { title: row.title }),
      icon: icon(Pencil),
      link: <Link href={composeHref('edit', row.id) as Route} />,
    });
  if (row.status !== 'ended' && row.status !== 'gave_up')
    actions.push({
      id: 'end',
      label: t('end'),
      name: t('endNamed', { title: row.title }),
      icon: icon(CircleStop),
      onClick: () => row.onEnd(row),
    });
  if (['sent', 'ended', 'gave_up'].includes(row.status))
    actions.push({
      id: 'again',
      label: t('again'),
      name: t('againNamed', { title: row.title }),
      icon: icon(Send),
      link: <Link href={composeHref('from', row.id) as Route} />,
    });
  return <RowActions actions={actions} />;
}

/** Behind the row's arrow: only what the row does not say. */
function Details({ row }: { row: Row }) {
  const t = useTranslations('ops.messages');
  const format = useFormatter();
  const { companies } = row;
  return (
    <div className="flex flex-col items-start gap-2 text-body text-text">
      <p className="break-words">{row.body}</p>
      <p>
        {t('detail', {
          where: t(`where.${row.kind}`),
          to: row.roles.map((role) => t(`role.${role}`)).join(', '),
          scope: t(`scope.${row.scope}`),
        })}
      </p>
      {companies && companies.names.length > 0 && (
        <p>
          {t('companies', {
            names: format.list(
              companies.more > 0 ? [...companies.names, t('more', { count: companies.more })] : companies.names,
              { type: 'conjunction' },
            ),
          })}
        </p>
      )}
      {row.sent > 0 &&
        (row.seen === null ? (
          <p className="text-meta text-text-2">{t('tooFew')}</p>
        ) : (
          <p className="flex flex-wrap items-center gap-2">
            {t('saw', { seen: row.seen, sent: row.sent, pressed: row.pressed ?? 0 })}
            <progress value={row.seen} max={row.sent} aria-label={t('seenBar')} className="h-1 w-16 accent-text" />
            <ValueBasis basis="observed" label={t('figures.observed')} />
          </p>
        ))}
    </div>
  );
}

function Message({ row }: { row: Row }) {
  return <span className="block max-w-44 truncate font-bold text-text">{row.title}</span>;
}
function SentTo({ row }: { row: Row }) {
  const t = useTranslations('ops.messages.sentTo');
  // For a chosen list, the others are counted: this company is one of them.
  if (row.scope === 'chosen')
    return t('chosen', { others: (row.companies?.names.length ?? 1) + (row.companies?.more ?? 0) - 1 });
  return t(row.scope);
}
const sentToCell = (row: Row) => <SentTo row={row} />;
function To({ row }: { row: Row }) {
  const t = useTranslations('ops.messages');
  if (row.status === 'held' && row.sent) return t('told', { count: row.sent });
  return t('people', { count: row.status === 'planned' ? row.expected : row.sent || row.expected });
}
function When({ row }: { row: Row }) {
  const format = useFormatter();
  // The zone is said once, in the column's heading.
  return `${format.dateTime(row.sendAt, 'dayMonth')}, ${format.dateTime(row.sendAt, 'clock')}`;
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & {
  id: 'message' | 'kind' | 'to' | 'when' | 'status' | 'action';
})[] = [
  { id: 'message', cell: (row) => <Message row={row} /> },
  { id: 'kind', nowrap: true, cell: (row) => <KindChip kind={row.kind} /> },
  { id: 'to', nowrap: true, cell: (row) => <To row={row} /> },
  { id: 'when', nowrap: true, cell: (row) => <When row={row} /> },
  { id: 'status', nowrap: true, cell: (row) => <Status row={row} /> },
  { id: 'action', nowrap: true, actions: true, cell: (row) => <Actions row={row} /> },
];

export function MessagesList({
  view,
  actions,
  company,
}: {
  view: MessagesView;
  actions: MessagesActions;
  /** The company whose tab this is (AIV-P2-245): its address. */
  company?: string;
}) {
  const t = useTranslations('ops.messages');
  const tp = useTranslations('pager');
  const tc = useTranslations('tableCards');
  const { rows, filter, page, total, week, held, stopped } = view;
  const pages = Math.ceil(total / PAGE);
  const zone = zoneLabel(useTimeZone());
  const [openId, setOpenId] = useState<string | null>(null);

  const columns: DataTableColumn<Row>[] = [
    ...cells.flatMap((cell) => [
      // "Sent to" sits beside how many it reached.
      ...(company && cell.id === 'to'
        ? [{ id: 'sentTo', header: t('columns.sentTo'), nowrap: true, cell: sentToCell }]
        : []),
      { ...cell, header: t(`columns.${cell.id}`, { zone }) },
    ]),
    detailsColumn<Row>(
      t('columns.details'),
      (open) => t(open ? 'hideDetails' : 'showDetails'),
      (open, row) => t(open ? 'hideDetailsOf' : 'showDetailsOf', { title: row.title }),
      openId,
      (id) => setOpenId((was) => (was === id ? null : id)),
    ),
  ];
  const shown: Row[] = rows.map((row) => ({ ...row, onEnd: actions.onEnd }));
  return (
    <div className="flex flex-col gap-5">
      {week && <Figures week={week} />}
      {held && <Note tone="warn" lead={t('heldNote')} />}
      {stopped && <Note tone="warn" lead={t('stoppedNote')} />}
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
        renderDetails={(row) => row.id === openId && <Details row={row} />}
        emptyMessage={t(filter !== 'all' ? 'noMatch' : company ? 'emptyCompany' : 'empty')}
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
              hrefFor={(to) => messagesHref(filter, to + 1, company)}
              renderLink={(href, props) => <Link href={href as Route} prefetch={false} {...props} />}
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
