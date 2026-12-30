'use client';

// The support list (AIV-P2-187), ported from A-Support.dc.html. Deviations:
// - "New request for a customer" is in the page's bottom bar, not in the header (DESIGN.md "List pages", AIV-P1-765).
// - The "One problem, 2 requests" band is SupportProblems.tsx, above the list (AIV-P2-189).
// - No search box: the list is ordered from the platform index, which holds nothing anybody typed (ADR-028 point 3).
// - "Who has it" also has an Assign button on every row, so a request goes to anyone on the team from the list
//   (owner, AIV-P2-187); the dialog shows each person's open requests, the least busy first.
// - "Happy with the answer" counts "Great", "Fine" and "Poor": a rating is one of three words, not 4.7 of 5.
// - Each figure carries its value basis (AGENTS.md 1.7); the team panel says "Free" for someone with none.
// - The frame is the console's own (AIV-P1-335): no top-bar search, bell or breadcrumb.
// - A fifth tab, "Solved" (fixed and closed, latest first), so a solved request stays reachable (AIV-P2-239).
// - Under it the "Answer in" column is "Status" (Fixed or Closed), and there is no "Take it" or "Assign".
// - On a company's Support tab (AIV-P2-245, on no artboard) the list is that company's alone, without "Today" and the
//   team, which are about everyone's requests.
import { useTranslations } from '@credalent/i18n/react';
import {
  Avatar,
  Button,
  Card,
  DataTable,
  FilterTabs,
  IconButton,
  Pager,
  Tile,
  ValueBasis,
  type DataTableColumn,
  type TileTone,
} from '@credalent/ui';
import { QUEUE_FILTERS, type Stuck, type Subject } from '@credalent/support';
import { Bug, CircleHelp, Lightbulb, UserCog, UserPlus, type LucideIcon } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  answerUsed,
  requestHref,
  supportHref,
  type AssignTarget,
  type SupportQueue,
  type SupportRow,
  type TakeNotice,
} from '../domain/support.ts';
import { StuckChip, Notice, useTimeLeft } from './SupportParts.tsx';

const isSolved = (row: SupportRow) => row.status === 'fixed' || row.status === 'closed';

const subjectIcons: Record<Subject, LucideIcon> = {
  broken: Bug,
  question: CircleHelp,
  account: UserCog,
  idea: Lightbulb,
};
const tileTones: Record<Stuck, TileTone> = { stuck: 'err', slow: 'warn', no_hurry: 'brand' };

type Props = {
  queue: SupportQueue;
  taking: boolean;
  notice: TakeNotice;
  onTake: (requestId: string) => void;
  onAssign: (target: AssignTarget) => void;
  onFilterChange: (filter: string) => void;
  /** The company whose tab this is (AIV-P2-245): its address. */
  company?: string;
};

type HolderProps = Pick<Props, 'taking' | 'onTake' | 'onAssign'> & { row: SupportRow; me: string };
type Row = SupportRow & { holder: ReactNode };

function RequestCell({ row }: { row: SupportRow }) {
  const t = useTranslations('ops.support');
  const Icon = subjectIcons[row.subject];
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Tile tone={tileTones[row.stuck]} className="max-md:hidden">
        <Icon aria-hidden="true" className="size-4.5" />
      </Tile>
      <span className="min-w-0">
        <Link
          href={requestHref(row.id) as Route}
          className="block max-w-52 truncate font-bold text-text hover:underline"
        >
          {row.title ?? t('removed')}
        </Link>
        <span className="block max-w-52 truncate text-meta text-text-2">
          {row.candidate
            ? t('whoCandidate', { number: row.number, ending: row.candidate })
            : t('who', { number: row.number, company: row.company ?? t('noCompany'), asker: row.asker ?? t('noName') })}
        </span>
      </span>
    </span>
  );
}

function AnswerCell({ row }: { row: SupportRow }) {
  const t = useTranslations('ops.support');
  const timeLeft = useTimeLeft();
  if (isSolved(row)) return <span className="text-meta text-text-2">{t(`statuses.${row.status}`)}</span>;
  if (row.minutesLeft === null)
    return <span className="text-meta text-text-2">{t(row.waiting ? 'waitingForThem' : 'answered')}</span>;
  const late = row.minutesLeft < 0;
  return (
    <span className="block w-28">
      <span className={`font-bold ${late ? 'text-err-text' : 'text-text'}`}>{timeLeft(row.minutesLeft)}</span>
      <span aria-hidden="true" className="mt-1 block h-1.5 rounded-full bg-score-track">
        <span
          className={`block h-full rounded-full ${late ? 'bg-err-text' : 'bg-score-fill'}`}
          style={{ width: `${answerUsed(row.stuck, row.minutesLeft)}%` }}
        />
      </span>
    </span>
  );
}

function HolderCell({ row, me, taking, onTake, onAssign }: HolderProps) {
  const t = useTranslations('ops.support');
  const holder = row.assigneeUserId === me ? t('you') : (row.assigneeName ?? t('noName'));
  // Nobody takes or passes on a solved one.
  if (isSolved(row)) return <span>{row.assigneeUserId === null ? t('request.nobody') : holder}</span>;
  return (
    <span className="flex items-center gap-2">
      {row.assigneeUserId === null ? (
        <Button
          variant="secondary"
          disabled={taking}
          aria-label={t('takeNumber', { number: row.number })}
          onClick={() => onTake(row.id)}
        >
          {t('take')}
        </Button>
      ) : (
        <span>{holder}</span>
      )}
      <IconButton
        variant="ghost"
        label={t('assign.open')}
        aria-label={t('assign.openNumber', { number: row.number })}
        icon={<UserPlus aria-hidden="true" className="size-4" />}
        onClick={() => onAssign(row)}
      />
    </span>
  );
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: 'request' | 'stuck' | 'answer' | 'holder' })[] = [
  { id: 'request', cell: (row) => <RequestCell row={row} /> },
  { id: 'stuck', nowrap: true, cell: (row) => <StuckChip stuck={row.stuck} /> },
  { id: 'answer', nowrap: true, cell: (row) => <AnswerCell row={row} /> },
  { id: 'holder', nowrap: true, cell: (row) => row.holder },
];

export function SupportList({ queue, taking, notice, onTake, onAssign, onFilterChange, company }: Props) {
  const t = useTranslations('ops.support');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const { rows, filter, page, pageSize, total, counts, me } = queue;
  // Solved ones have no time to answer: the column says Fixed or Closed.
  const columns = cells.map((cell) => ({
    ...cell,
    header: t(`columns.${filter === 'solved' && cell.id === 'answer' ? 'state' : cell.id}`),
  }));
  const shown: Row[] = rows.map((row) => ({
    ...row,
    holder: <HolderCell {...{ row, me, taking, onTake, onAssign }} />,
  }));

  const pages = Math.ceil(total / pageSize);
  return (
    <div className={company ? 'flex flex-col' : 'grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]'}>
      <div className="flex min-w-0 flex-col gap-3">
        <Notice notice={notice} />
        <FilterTabs
          label={t('filterLabel')}
          value={filter}
          onValueChange={onFilterChange}
          tabs={QUEUE_FILTERS.map((id) => ({ value: id, label: t(`filters.${id}`), count: counts[id] }))}
        />
        <DataTable
          caption={t('caption')}
          columns={columns}
          rows={shown}
          getRowId={(row) => row.id}
          // `counts.all` is the open ones only, so a company with solved requests has had some.
          emptyMessage={t(
            filter === 'solved' || counts.all > 0
              ? 'noMatch'
              : !company
                ? 'empty'
                : counts.solved > 0
                  ? 'emptyCompanyOpen'
                  : 'emptyCompany',
          )}
          stackBelow={{
            title: 'request',
            action: 'holder',
            sortLabel: tc('sortLabel'),
            ascendingLabel: tc('ascending'),
            descendingLabel: tc('descending'),
          }}
          footer={
            pages > 1 && (
              <Pager
                page={page - 1}
                pages={pages}
                hrefFor={(to) => supportHref(filter, to + 1, company)}
                renderLink={(href, props) => <Link href={href as Route} prefetch={false} {...props} />}
                summary={tp('summary', {
                  from: (page - 1) * pageSize + 1,
                  to: (page - 1) * pageSize + rows.length,
                  total,
                })}
                label={tp('label')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page, pages })}
              />
            )
          }
        />
      </div>
      {!company && (
        <div className="flex flex-col gap-5">
          <Today figures={queue.figures} />
          <Team queue={queue} />
        </div>
      )}
    </div>
  );
}

function Today({ figures }: { figures: SupportQueue['figures'] }) {
  const t = useTranslations('ops.support.today');
  const timeT = useTranslations('ops.support.time');
  const { answeredOnTime, firstAnswerMinutes, solvedInOneReply, ratings } = figures;
  const percent = (part: number, of: number) => t('percent', { value: part / of });
  const lines: [string, ReactNode][] = [
    ['answeredOnTime', answeredOnTime && percent(answeredOnTime.met, answeredOnTime.of)],
    ['firstAnswer', firstAnswerMinutes === null ? null : timeT('minutes', { minutes: firstAnswerMinutes })],
    ['solvedInOne', solvedInOneReply && percent(solvedInOneReply.count, solvedInOneReply.of)],
    ['happy', ratings && t('ratings', ratings)],
  ];
  return (
    <Card as="section" level={2} title={t('title')}>
      <dl className="flex flex-col">
        {lines.map(([id, value]) => (
          <div key={id} className="flex flex-col gap-1 border-t border-border py-2">
            <dt className="text-meta text-text-2">{t(id as 'happy')}</dt>
            <dd className="flex flex-wrap items-center justify-between gap-2">
              {value === null ? (
                <ValueBasis basis="not-available" label={t('notAvailable')} />
              ) : (
                <>
                  <span className="text-body font-bold text-text">{value}</span>
                  <ValueBasis basis="observed" label={t('observed')} />
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Team({ queue }: { queue: SupportQueue }) {
  const t = useTranslations('ops.support');
  const most = Math.max(1, ...queue.team.map((m) => m.open));
  return (
    <Card as="section" level={2} title={t('team')}>
      <ul className="flex flex-col gap-3">
        {queue.team.map((member) => (
          <li key={member.id} className="flex flex-col gap-2">
            <span className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                <Avatar name={member.name} />
                <span className="truncate font-bold text-text">{member.name}</span>
              </span>
              <span className="text-meta whitespace-nowrap text-text-2">{t('load', { count: member.open })}</span>
            </span>
            <span aria-hidden="true" className="block h-1.5 rounded-full bg-score-track">
              <span
                className="block h-full rounded-full bg-score-fill"
                style={{ width: `${(member.open / most) * 100}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
