'use client';

// The privacy request queue (AIV-P1-404, #1219; AIV-P5-018, #299; AIV-P5-061, #1371), ported from APrivacy.dc.html:
// Request, From, Data held by, Status and Due, with Age. Not ported, each for a reason:
// - Due reads days left, "Due soon" or "Overdue", as #299's queue does; the date ("Due 2 Dec") is behind the arrow.
// - The "From" email: every row reads "Candidate · …" and three characters of the account id, or for a deletion of the
//   request id (ADR-012 point 7).
// - "Open" under the table: a correction request opens its preview from the row's icon, as a deletion does.
// - "Not confirmed in time" (14 days) and the "Finished" list are not on the artboard.
// - The preview (AIV-P5-086) opens on the shared preview-confirm card from the row's icon, not from "Open" under the
//   table, and lists what the erasure really does. Not promised, because it does not do it: the public portfolio and the
//   Plus subscription (the candidate's own account, which only "Delete my account and data" ends), a phrase in place of
//   the scores (they are deleted), receipts (Stripe's), telling each workspace, and a confirmation to the candidate.
// - "Close request" (also for a correction, AIV-P5-061), "Change status" and "Run again" (AIV-P5-085) are not on the
//   artboard.
// - "Data held by" names the workspace of a one-workspace deletion; one in several reads "1 of 2 workspaces", and an
//   correction request its count.
// - The artboard's export request, and "export" in its subtitle, are not ported until the export file exists (owner,
//   29 Dec 2026).
// - The request id, the date asked, the due date and who set the status are behind the row's arrow (one-line rows).
// - The sidebar item carries no count: only Support's does. No "Synthetic demo data" chip or assistant panel: the
//   console frame has none (AIV-P1-335); its top bar's search box is the frame's (AIV-P5-063).
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card, Chip, DataTable, Empty, IconButton, Pager, type DataTableColumn } from '@credalent/ui';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  CircleX,
  Clock,
  Mail,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { isFinished, requestEnding, type DataRequestRow, type DeletionRow } from '../domain/privacy.ts';

export type PrivacyRow = (DeletionRow & { handledByName: string | null }) | DataRequestRow;

const STATUS_LOOK = {
  open: { tone: 'info', Icon: CircleDot },
  in_progress: { tone: 'warn', Icon: Clock },
  done: { tone: 'ok', Icon: Check },
  closed: { tone: 'neutral', Icon: CircleX },
  waiting: { tone: 'neutral', Icon: Mail },
  verified: { tone: 'info', Icon: ShieldCheck },
  with_workspace: { tone: 'warn', Icon: Send },
  preparing: { tone: 'warn', Icon: Clock },
  lapsed: { tone: 'neutral', Icon: CircleX },
} as const;

const ending = (row: PrivacyRow) => (row.kind ? row.ending : requestEnding(row.requestId));

function Details({ row }: { row: PrivacyRow }) {
  const t = useTranslations('ops.privacy');
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-1 text-body wrap-anywhere text-text">
      {!row.kind && row.workspaceName && <p>{t('heldByName', { name: row.workspaceName })}</p>}
      <p>{t('requestId', { id: row.requestId })}</p>
      <p>{t('asked', { date: format.dateTime(row.requestedAt, 'fullDate') })}</p>
      <p>{t('due', { date: format.dateTime(row.dueAt, 'fullDate') })}</p>
      {!row.kind && row.handledByName && <p>{t('setBy', { name: row.handledByName })}</p>}
      {row.kind && row.waitingNames.length > 0 && <p>{t('waitingOn', { names: row.waitingNames.join(', ') })}</p>}
    </div>
  );
}

function DetailsArrow({ request, open, onPress }: { request: string; open: boolean; onPress: () => void }) {
  const t = useTranslations('ops.privacy');
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <IconButton
      variant="ghost"
      label={t(open ? 'hide' : 'show')}
      aria-label={t(open ? 'hideFor' : 'showFor', { request })}
      aria-expanded={open}
      icon={<Icon aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
      onClick={onPress}
    />
  );
}

function StatusCell({ row }: { row: PrivacyRow }) {
  const t = useTranslations('ops.privacy');
  const { tone, Icon } = STATUS_LOOK[row.status];
  return (
    <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
      {!row.kind && row.closedAs ? t('closedWith', { kind: t(`closedAs.${row.closedAs}`) }) : t(`status.${row.status}`)}
    </Chip>
  );
}

function DueCell({ row }: { row: PrivacyRow }) {
  const t = useTranslations('ops.privacy');
  if (row.overdue)
    return (
      <Chip tone="err" icon={<AlertTriangle aria-hidden="true" />}>
        {t('overdue')}
      </Chip>
    );
  if (row.dueSoon)
    return (
      <Chip tone="warn" icon={<Clock aria-hidden="true" />}>
        {t('dueSoon')}
      </Chip>
    );
  return t('dueIn', { days: row.daysLeft });
}

function HeldByCell({ row }: { row: PrivacyRow }) {
  const t = useTranslations('ops.privacy');
  if (row.kind) return t('heldByCount', { count: row.total });
  // One line whatever the name's length: cut short here, whole behind the arrow.
  return row.workspaceName ? (
    <span className="block max-w-24 truncate xl:max-w-56" title={row.workspaceName}>
      {row.workspaceName}
    </span>
  ) : (
    t('progress', { done: row.done, total: row.total })
  );
}

function KindCell({ row }: { row: PrivacyRow }) {
  return useTranslations('ops.privacy')(`kinds.${row.kind ?? 'delete'}`);
}

function AgeCell({ row }: { row: PrivacyRow }) {
  return useTranslations('ops.privacy')('age', { days: row.ageDays });
}

function CompletedCell({ row }: { row: PrivacyRow }) {
  const format = useFormatter();
  return row.completedAt && format.dateTime(row.completedAt, 'fullDate');
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const kindColumn = { id: 'kind', nowrap: true, cell: (row: PrivacyRow) => <KindCell row={row} /> };
const heldByColumn = { id: 'heldBy', nowrap: true, cell: (row: PrivacyRow) => <HeldByCell row={row} /> };
const ageColumn = { id: 'age', nowrap: true, cell: (row: PrivacyRow) => <AgeCell row={row} /> };
const statusColumn = { id: 'status', cell: (row: PrivacyRow) => <StatusCell row={row} /> };
const dueColumn = { id: 'due', nowrap: true, cell: (row: PrivacyRow) => <DueCell row={row} /> };
const completedColumn = { id: 'completed', nowrap: true, cell: (row: PrivacyRow) => <CompletedCell row={row} /> };

const PAGE_SIZE = 10;

type Shown = PrivacyRow & { arrow: ReactNode };
const arrowColumn = { id: 'details', actions: true, cell: (row: Shown) => row.arrow };

/** One of the two lists, 10 rows a page. */
function RequestTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: DataTableColumn<PrivacyRow>[];
  rows: PrivacyRow[];
}) {
  const t = useTranslations('ops.privacy');
  const [wanted, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(wanted, pages - 1);
  const shown: Shown[] = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => ({
    ...row,
    arrow: (
      <DetailsArrow
        request={t('from', { ending: ending(row) })}
        open={row.requestId === openId}
        onPress={() => setOpenId(row.requestId === openId ? null : row.requestId)}
      />
    ),
  }));
  return (
    <DataTable
      caption={caption}
      columns={[...columns, { ...arrowColumn, header: t('columns.details') }]}
      renderDetails={(row) => row.requestId === openId && <Details row={row} />}
      rows={shown}
      getRowId={(row) => row.requestId}
      emptyMessage={t('noneWaiting')}
      footer={
        pages > 1 && (
          <Pager
            page={page}
            pages={pages}
            onPage={setPage}
            summary={t('pages.summary', {
              from: page * PAGE_SIZE + 1,
              to: page * PAGE_SIZE + shown.length,
              total: rows.length,
            })}
            label={t('pages.label', { list: caption })}
            previousLabel={t('pages.previous')}
            nextLabel={t('pages.next')}
            status={t('pages.status', { page: page + 1, pages })}
          />
        )
      }
    />
  );
}

export function PrivacyQueue({
  rows,
  renderAction,
}: {
  rows: PrivacyRow[];
  renderAction: (row: PrivacyRow, request: string) => ReactNode;
}) {
  const t = useTranslations('ops.privacy');
  if (rows.length === 0)
    return (
      <Card flush>
        <Empty level={2} title={t('empty')} />
      </Card>
    );
  const shared: DataTableColumn<PrivacyRow>[] = [
    { ...kindColumn, header: t('columns.request') },
    { id: 'from', header: t('columns.from'), nowrap: true, cell: (row) => t('from', { ending: ending(row) }) },
    { ...heldByColumn, header: t('columns.heldBy') },
    { ...statusColumn, header: t('columns.status') },
  ];
  const action: DataTableColumn<PrivacyRow> = {
    id: 'action',
    header: t('columns.action'),
    actions: true,
    cell: (row) =>
      (row.kind
        ? row.status === 'verified' || row.status === 'with_workspace'
        : row.changeable || row.approvable || row.stuck) && renderAction(row, t('from', { ending: ending(row) })),
  };
  // Newest first: what was just completed is on the first page.
  const completed = rows
    .filter(isFinished)
    .toSorted((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0));
  return (
    <>
      <RequestTable
        caption={t('title')}
        columns={[
          ...shared,
          { ...ageColumn, header: t('columns.age') },
          { ...dueColumn, header: t('columns.due') },
          action,
        ]}
        rows={rows.filter((r) => !isFinished(r))}
      />
      {completed.length > 0 && (
        <section aria-labelledby="completed-requests" className="flex flex-col gap-3">
          <h2 id="completed-requests" className="font-display text-section text-text">
            {t('completed')}
          </h2>
          <RequestTable
            caption={t('completed')}
            columns={[...shared, { ...completedColumn, header: t('columns.completed') }]}
            rows={completed}
          />
        </section>
      )}
    </>
  );
}
