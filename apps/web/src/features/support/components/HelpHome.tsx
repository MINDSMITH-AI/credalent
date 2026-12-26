'use client';

import { defaultLocale, formatDate, zoneLabel } from '@credalent/i18n';
import { useTimeZone, useTranslations } from '@credalent/i18n/react';
import {
  Accordion,
  Button,
  buttonClassName,
  Card,
  DataTable,
  Input,
  Note,
  Pager,
  type DataTableColumn,
} from '@credalent/ui';
import { Bell, Check } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import {
  ANSWERS,
  searchAnswers,
  SUPPORT_ZONE,
  type FollowView,
  type KnownProblem,
  type RequestRow,
} from '../domain/help.ts';
import { StatusChip } from './StatusChip.tsx';

// AIV-P2-185: docs/01-design/artboards/R-Help.dc.html. Deviations:
// - the known-problem banner shows the operator's own words, with no second bold sentence (AIV-P2-189);
// - no "We usually answer in 2 hours": no answer time is measured yet (AGENTS.md 1.7); the hours say Gulf time;
// - the answers open in place (the ticket), where the artboard draws links, and say what the product does today;
// - "New request" is secondary: "Ask us" is the view's one primary button (DESIGN.md);
// - the number is plain mono text and "Open" a link button; 10 rows a page with the shared pager; on a phone, cards;
// - an admin's list is the whole workspace's, and says so.

const cells: (Omit<DataTableColumn<RequestRow>, 'header'> & {
  id: 'number' | 'title' | 'status' | 'updated' | 'open';
})[] = [
  { id: 'number', cell: (row) => <span className="font-mono text-meta">{row.number}</span>, nowrap: true },
  { id: 'title', cell: (row) => <Title row={row} /> },
  { id: 'status', cell: (row) => <StatusChip standing={row.standing} />, nowrap: true },
  { id: 'updated', cell: (row) => <Updated at={row.updatedAt} />, nowrap: true },
  { id: 'open', cell: (row) => <Open row={row} />, actions: true },
];

function Title({ row }: { row: RequestRow }) {
  const t = useTranslations('help');
  return <span className="block max-w-120 truncate font-bold text-text">{row.title ?? t('removed')}</span>;
}

function Updated({ at }: { at: Date }) {
  return formatDate(at, defaultLocale, useTimeZone());
}

function Open({ row }: { row: RequestRow }) {
  const t = useTranslations('help.list');
  return (
    <Link
      href={`/app/help/${row.id}` as Route}
      className={buttonClassName('secondary', 'compact')}
      aria-label={t('openName', { number: row.number })}
    >
      {t('open')}
    </Link>
  );
}

export type HelpHomeProps = {
  /** The member's first name; null when only their email is known. */
  firstName: string | null;
  admin: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  rows: RequestRow[];
  total: number;
  /** From 1. */
  page: number;
  pageSize: number;
  problems: KnownProblem[];
  follow: FollowView;
};

export function HelpHome({
  firstName,
  admin,
  query,
  onQueryChange,
  rows,
  total,
  page,
  pageSize,
  problems,
  follow,
}: HelpHomeProps) {
  const t = useTranslations('help');
  const tp = useTranslations('pager');
  const tc = useTranslations('tableCards');
  const answers = searchAnswers(
    ANSWERS.map((id) => ({ id, title: t(`answers.${id}.title`), body: t(`answers.${id}.body`) })),
    query,
  );
  const newRequest = (
    <Link href="/app/help/new" className={buttonClassName('secondary')}>
      {t('list.new')}
    </Link>
  );
  return (
    <div className="flex flex-col gap-6">
      {problems.map((problem) => (
        <Note key={problem.id} tone="warn" lead={problem.title} className="max-w-none [&>span]:flex-1">
          <span className="block wrap-anywhere">{problem.text}</span>
          <Button
            variant="secondary"
            size="compact"
            className="mt-2"
            aria-disabled={follow.following(problem) || follow.pending}
            onClick={() => !follow.following(problem) && follow.onFollow(problem.id)}
          >
            {follow.following(problem) ? (
              <Check aria-hidden="true" className="size-4" />
            ) : (
              <Bell aria-hidden="true" className="size-4" />
            )}
            {t(follow.following(problem) ? 'problem.following' : 'problem.tell')}
          </Button>
        </Note>
      ))}
      {follow.failed && (
        <p role="alert" className="text-body font-bold text-err-text">
          {t('problem.failed')}
        </p>
      )}
      <Card tone="panel">
        <div className="flex flex-col items-center gap-4 px-4 py-8 text-center">
          <h1 className="font-display text-title text-on-panel">
            {firstName ? t('greeting', { name: firstName }) : t('greetingNoName')}
          </h1>
          <div className="flex w-full max-w-170 flex-wrap gap-2">
            <Input
              type="search"
              aria-label={t('search')}
              placeholder={t('searchExample')}
              autoComplete="off"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              className="min-w-60 flex-1"
            />
            <Link href="/app/help/new" className={buttonClassName('primary')}>
              {t('askUs')}
            </Link>
          </div>
          <p className="text-body text-on-panel-2">{t('hours', { zone: zoneLabel(SUPPORT_ZONE) })}</p>
        </div>
      </Card>
      <section aria-label={t('answersLabel')}>
        {answers.length > 0 ? (
          <ul className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
            {answers.map((answer) => (
              <Card as="li" key={answer.id}>
                <Accordion title={answer.title}>
                  <p className="pt-2 text-body text-text-2">{answer.body}</p>
                </Accordion>
              </Card>
            ))}
          </ul>
        ) : (
          <output className="block text-body text-text-2">{t('noAnswer')}</output>
        )}
      </section>
      <section aria-labelledby="my-requests" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="my-requests" className="font-display text-section text-text">
              {t('list.title')}
            </h2>
            {admin && <p className="text-meta text-text-3">{t('list.admin')}</p>}
          </div>
          {total > 0 && newRequest}
        </div>
        <DataTable<RequestRow>
          caption={t('list.title')}
          columns={cells.map((column) => ({ ...column, header: t(`list.columns.${column.id}`) }))}
          rows={rows}
          getRowId={(row) => row.id}
          stackBelow={{
            title: 'title',
            action: 'open',
            sortLabel: tc('sortLabel'),
            ascendingLabel: tc('ascending'),
            descendingLabel: tc('descending'),
          }}
          emptyMessage={
            <span className="flex flex-col items-start gap-3">
              {t('list.empty')}
              {newRequest}
            </span>
          }
          {...(total > pageSize && {
            footer: (
              <Pager
                page={page - 1}
                pages={Math.ceil(total / pageSize)}
                hrefFor={(to) => `/app/help?page=${to + 1}`}
                renderLink={(href, props) => <Link href={href as Route} {...props} />}
                summary={tp('summary', {
                  from: (page - 1) * pageSize + 1,
                  to: Math.min(total, page * pageSize),
                  total,
                })}
                label={t('list.pages')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page, pages: Math.ceil(total / pageSize) })}
              />
            ),
          })}
        />
      </section>
    </div>
  );
}
