// Notifications sent (AIV-P2-191), ported from A-Notify.dc.html. Deviations:
// - "Sent this week" counts messages written by hand and the people they reached; the app's own are not counted across
//   workspaces, so there is no "5 by hand, 407 automatic" line.
// - "Turned off" and its "most often" line are not measured: "not yet available". So is "half within 20 minutes".
// - "Where" has no phone (AIV-P2-195). "To" is a count: who it was for sits under the message's title.
// - "4 approved" and "19 opened it" are one figure, how many pressed the button.
// - Fewer than 5 people: "too few to show" instead of what they did.
// - A live message's row reads its seen figure, not a "live" chip; "Live now" is the filter.
// - The message's text opens under its row.
// - The page head's breadcrumb "Messages / Notifications" is left out, as on the other console pages.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  buttonClassName,
  Button,
  Card,
  Chip,
  DataTable,
  FilterTabs,
  Note,
  Pager,
  PreviewConfirmCard,
  ValueBasis,
  type ChipTone,
  type DataTableColumn,
} from '@credalent/ui';
import {
  Bell,
  Check,
  CircleStop,
  Clock,
  Mail,
  PanelTop,
  PauseCircle,
  Send,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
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
import { KindChip } from './KindChip.tsx';

const PAGE = 10;

function Figures({ week }: { week: MessagesView['week'] }) {
  const t = useTranslations('ops.messages.figures');
  const share = (part: number | null) =>
    week.counted && part !== null ? t('percent', { value: part / week.counted }) : null;
  const figures = [
    ['sent', week.messages ? t('sentValue', { people: week.sent, messages: week.messages }) : null],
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
            <Card>
              <p className="text-meta text-text-2">{t(id)}</p>
              <div className="flex flex-col gap-1">
                {value === null ? (
                  <ValueBasis basis="not-available" label={t(withheld(id) ? 'tooFew' : 'notAvailable')} />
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

function Result({ row }: { row: Row }) {
  const t = useTranslations('ops.messages');
  const [Icon, tone] = STATES[row.status];
  return (
    <span className="flex items-center gap-2">
      <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
        {t(`status.${row.status}`)}
      </Chip>
      {row.sent > 0 &&
        (row.seen === null ? (
          <span className="text-meta text-text-2">{t('tooFew')}</span>
        ) : (
          <>
            {t('saw', { seen: row.seen, sent: row.sent, pressed: row.pressed ?? 0 })}
            <progress
              value={row.seen}
              max={row.sent}
              aria-label={t('seenBar')}
              className="h-1 w-16 accent-text max-lg:hidden"
            />
            <ValueBasis basis="observed" label={t('figures.observed')} />
          </>
        ))}
    </span>
  );
}

function RowActions({ row }: { row: Row }) {
  const t = useTranslations('ops.messages');
  const waiting = row.status === 'planned' || row.status === 'held';
  return (
    <span className="flex items-center justify-end gap-2">
      {waiting && (
        <Link href={composeHref('edit', row.id) as Route} className={buttonClassName('secondary')}>
          {t('edit')}
        </Link>
      )}
      {row.status !== 'ended' && row.status !== 'gave_up' && (
        <Button variant="secondary" aria-label={t('endNamed', { title: row.title })} onClick={() => row.onEnd(row)}>
          {t('end')}
        </Button>
      )}
      {['sent', 'ended', 'gave_up'].includes(row.status) && (
        <Link href={composeHref('from', row.id) as Route} className={buttonClassName('secondary')}>
          {t('again')}
        </Link>
      )}
    </span>
  );
}

function Message({ row }: { row: Row }) {
  const t = useTranslations('ops.messages');
  const roles = row.roles.map((role) => t(`role.${role}`)).join(', ');
  return (
    <span className="flex max-w-64 flex-col">
      <span className="truncate font-bold text-text">{row.title}</span>
      <span className="truncate text-meta text-text-2">
        {row.scope === 'all' ? roles : t('audience', { roles, scope: t(`scope.${row.scope}`) })}
      </span>
    </span>
  );
}
const PLACES: Record<MessageRowView['kind'], ('bell' | 'banner' | 'email')[]> = {
  good_to_know: ['bell'],
  needs_you: ['bell', 'email'],
  act_now: ['bell', 'banner', 'email'],
};
const PLACE_ICONS = { bell: Bell, banner: PanelTop, email: Mail };
function Where({ row }: { row: Row }) {
  const t = useTranslations('ops.messages.compose.place');
  return (
    <span className="flex gap-1.5 text-text-2">
      {PLACES[row.kind].map((place) => {
        const Icon = PLACE_ICONS[place];
        return (
          <span key={place}>
            <Icon aria-hidden="true" className="size-4" />
            <span className="sr-only">{t(place)}</span>
          </span>
        );
      })}
    </span>
  );
}
function To({ row }: { row: Row }) {
  const waiting = row.status === 'planned' || row.status === 'held';
  const count = waiting ? row.expected : row.sent || row.expected;
  return useTranslations('ops.messages')('people', { count });
}
function When({ row }: { row: Row }) {
  const zone = zoneLabel(useTimeZone());
  return useTranslations('ops.messages')('at', { at: row.sendAt, zone });
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & {
  id: 'message' | 'kind' | 'to' | 'where' | 'when' | 'result' | 'action';
})[] = [
  { id: 'message', cell: (row) => <Message row={row} /> },
  { id: 'kind', nowrap: true, cell: (row) => <KindChip kind={row.kind} /> },
  { id: 'to', nowrap: true, cell: (row) => <To row={row} /> },
  { id: 'where', nowrap: true, cell: (row) => <Where row={row} /> },
  { id: 'when', nowrap: true, cell: (row) => <When row={row} /> },
  { id: 'result', nowrap: true, cell: (row) => <Result row={row} /> },
  { id: 'action', nowrap: true, actions: true, cell: (row) => <RowActions row={row} /> },
];

export function MessagesList({ view, actions }: { view: MessagesView; actions: MessagesActions }) {
  const t = useTranslations('ops.messages');
  const tp = useTranslations('pager');
  const tc = useTranslations('tableCards');
  const { rows, filter, page, total, week, held } = view;
  const pages = Math.ceil(total / PAGE);

  const columns: DataTableColumn<Row>[] = cells.map((cell) => ({ ...cell, header: t(`columns.${cell.id}`) }));
  const shown: Row[] = rows.map((row) => ({ ...row, onEnd: actions.onEnd }));
  return (
    <div className="flex flex-col gap-5">
      <Figures week={week} />
      {held && <Note tone="warn" lead={t('heldNote')} />}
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
