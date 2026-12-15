'use client';
// The Evidence stage, redesigned again (owner, Dec 2026) after the reference "credalent-evidence" (a compact summary,
// four status cards, one candidate table with opening rows, authorship checks below), on the layout of
// docs/01-design/artboards/EvidenceNum.dc.html ("4.3b Evidence, numeric"). Deviations:
// - The table is this page's own <table>, not the shared DataTable: rows open in place (a detail row under the row), only
//   candidates not yet asked carry a checkbox, and the header checkbox ticks every filtered candidate not yet asked on
//   every page; DataTable has none of the three. Its cells follow DataTable's spacing and tokens.
// - Four status cards are toggle buttons (aria-pressed) that filter the table; pressing the pressed card shows everyone.
//   "Not delivered" (AIV-P1-497) is drawn in the warning colour with its icon and word while any request bounced.
// - The compact line replaces the four Kpi tiles: CV coverage (the average, with the hatched bar), backed by work,
//   requests sent, candidates and competencies assessed, the CVs read (AIV-P1-468) and the "Observed" marker; with
//   nobody assessed the averages read "Not yet available" (AGENTS.md 1.7).
// - "Verified" square left out: nothing is called verified without a second independent source (AGENTS.md 1.6). A
//   square is Supported (Supporting or better), Claimed in the CV (a claim, hatched) or Not mentioned, each named in
//   words for assistive technology.
// - "To verify" is no column: it orders the table ("Biggest evidence gap first", ties in ranking order) and is the gap
//   between the CV and Backed columns. "Backed" is the weighted share of skills with Supporting work or better; it is not
//   the ranking's backed score, which also reads each skill's level against its need.
// - The next action is the row's own flow: "Request" opens the shared evidence request preview (nothing is sent until a
//   person confirms); "Check email" goes to My desk, where a bounced request is sent again after checking the address
//   (AIV-P1-170, AIV-P1-497); "View status" and "Review reply" open the candidate's profile (its request line, its
//   answers). A row with nothing to ask and no request offers none. "Open evidence" stays on every row.
// - The primary "Request evidence from N" asks the ticked candidates, else those whose request is "Draft ready"; it is
//   never the first N of the table. At most MAX_REQUEST per preview, said under it.
// - Hiring owners get no cards, checkboxes, request column or request actions (evidence requests are admins' and
//   recruiters'). The reference's per-row "Authorship check" flag is not drawn: the panel under the table has it.
// - Below md the status moves under the name, below lg the two percentages do, below sm the squares do; the table
//   then scrolls inside its box only if a name is very long.
// - Waiting for approval reads "Starts once the scoring guide is approved" (the code's one name, DESIGN.md).

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  RowActions,
  Skeleton,
  Toolbar,
  ToolbarSearch,
  ToolbarSelect,
  ValueBasis,
  buttonClassName,
  type ChipTone,
} from '@credalent/ui';
import {
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  FileText,
  TriangleAlert,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { MAX_REQUEST } from '@/features/ranking/domain/selection.ts';
import {
  nextAction,
  noRequestKey,
  PAGE_SIZE,
  requestGroup,
  selectable,
  skillState,
  SORTS,
  type EvidenceColumn,
  type EvidenceFilter,
  type EvidenceMatrixView,
  type RequestLine,
  type ScoredRow,
} from '../domain/jobEvidence.ts';
import { EvidenceRowDetail, Square } from './EvidenceRowDetail.tsx';

type EvidenceMatrixProps = {
  view: { status: 'loading' } | { status: 'error'; onRetry: () => void } | EvidenceMatrixView;
  /** A row's "Request" (not yet asked): that candidate's draft in the preview, for admins and recruiters only. */
  onRequestRow?: ((row: ScoredRow) => void) | undefined;
  /** "Request evidence from N" and its preview, for admins and recruiters only; the send checks it again. */
  request?: { count: number; onPreview: () => void; preview: ReactNode } | undefined;
  /** The next step's "Request evidence" for those with nothing backed: a preview that sends nothing (AIV-P1-278). */
  onRequestUnbacked?: (() => void) | undefined;
};

type Group = Exclude<EvidenceFilter, 'all'>;
const GROUPS: readonly Group[] = ['notAsked', 'undelivered', 'waiting', 'replied'];
const glyph = (Icon: typeof Circle) => <Icon aria-hidden="true" className="size-3.5 shrink-0" />;
// Status colour always travels with its icon and word (DESIGN.md); a bounced request is the one warning.
const STATUS: Record<Group, { tone: ChipTone; icon: ReactNode }> = {
  notAsked: { tone: 'neutral', icon: glyph(Circle) },
  undelivered: { tone: 'warn', icon: glyph(TriangleAlert) },
  waiting: { tone: 'info', icon: glyph(Clock) },
  replied: { tone: 'ok', icon: glyph(CheckCheck) },
};

const cell = 'border-b border-border px-3 py-3 align-middle first:ps-6 last:pe-6';

export function EvidenceMatrix({ view, request, onRequestUnbacked, onRequestRow }: EvidenceMatrixProps) {
  const t = useTranslations('jobEvidence');
  const ready = view.status === 'ready' ? view : null;
  return (
    <section aria-labelledby="evidence-by-competency" className="flex flex-col gap-4 self-stretch">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="evidence-by-competency" className="font-display text-section text-text">
            {t('summary.title')}
          </h2>
          {ready && (
            <p className="flex flex-wrap items-center gap-2 text-body text-text-2">
              {t('summary.line', { count: ready.counts.all, skills: ready.columns.length })}
              <ValueBasis basis="observed" label={t('basis.observed')} />
            </p>
          )}
        </div>
        {request && (
          <div className="flex flex-col items-end gap-1">
            <Button
              variant="primary"
              onClick={request.onPreview}
              disabled={request.count === 0}
              aria-describedby={request.count === 0 ? 'evidence-request-hint' : undefined}
            >
              {t('requestFrom', { count: request.count })}
            </Button>
            {request.count === 0 && (
              <span id="evidence-request-hint" className="text-meta text-text-2">
                {t('summary.requestHint')}
              </span>
            )}
          </div>
        )}
      </div>
      {ready && ready.selectedRows.length > MAX_REQUEST && (
        <p className="text-meta text-text-2">{t('requestCap', { max: MAX_REQUEST })}</p>
      )}
      {request?.preview}
      {ready?.requests && <StatusCards ready={ready} />}
      {ready && <Facts ready={ready} />}
      <Table view={view} onRequestRow={onRequestRow} />
      {ready && <Legend />}
      <NextStep ready={ready} onRequestUnbacked={onRequestUnbacked} />
    </section>
  );
}

/** Four toggle buttons, one per request state, each with its icon, word, count and what it calls for. */
function StatusCards({ ready }: { ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  return (
    <fieldset
      aria-label={t('summary.cardsLabel')}
      className="m-0 grid min-w-0 grid-cols-2 gap-3 border-0 p-0 lg:grid-cols-4"
    >
      {GROUPS.map((group) => {
        const pressed = ready.filter === group;
        const warn = group === 'undelivered' && ready.counts.undelivered > 0;
        return (
          <button
            key={group}
            type="button"
            aria-pressed={pressed}
            onClick={() => ready.onFilter(pressed ? 'all' : group)}
            className={`flex min-h-11 flex-col items-start gap-1 rounded-control border p-3.5 text-start transition-colors duration-motion ease-case motion-reduce:transition-none ${
              warn ? 'border-warn-border bg-warn-bg' : 'border-border bg-surface hover:bg-surface-subtle'
            } ${pressed ? 'inset-ring-2 inset-ring-action' : ''}`}
          >
            <span
              className={`inline-flex items-center gap-1.5 text-label font-bold ${warn ? 'text-warn-text' : 'text-text'}`}
            >
              {STATUS[group].icon}
              {t(`status.${group}`)}
            </span>
            <b className="font-display text-section text-text tabular-nums">
              {t('count', { value: ready.counts[group] })}
            </b>
            <span className="text-meta text-text-2">{t(`statusHint.${group}`)}</span>
          </button>
        );
      })}
    </fieldset>
  );
}

/** The compact figures line, every figure observed from the CVs and requests (AGENTS.md 1.7). */
function Facts({ ready }: { ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  const read = useTranslations('ranking.simple');
  const { stats } = ready;
  const percent = (value: number | null) => (value === null ? t('basis.notAvailable') : t('percentAverage', { value }));
  return (
    <ul
      aria-label={t('summary.facts')}
      className="m-0 flex list-none flex-wrap items-center gap-x-5 gap-y-2 p-0 text-body text-text-2"
    >
      <li className="inline-flex items-center gap-2">
        <b className="text-text">{t('summary.cvCoverage', { value: percent(stats.covers) })}</b>
        {/* Decorative: the figures beside it say the same. */}
        <span
          aria-hidden="true"
          className="relative block h-2.5 w-27.5 rounded-full bg-surface-subtle inset-ring inset-ring-border"
        >
          <span
            className="score-hatch absolute inset-y-0 start-0 rounded-full"
            style={{ width: `${stats.covers ?? 0}%` }}
          />
          <span
            className="score-solid absolute inset-y-0 start-0 rounded-full"
            style={{ width: `${stats.backed ?? 0}%` }}
          />
        </span>
      </li>
      <li>
        <b className="text-text">{t('summary.backed', { value: percent(stats.backed) })}</b>
      </li>
      {ready.requests && <li>{t('summary.sent', { count: stats.waiting + stats.undelivered + stats.replied })}</li>}
      <li>{t('summary.assessed', { count: ready.counts.all })}</li>
      <li>{t('summary.competencies', { count: ready.columns.length })}</li>
      {/* The job never says every CV was read when one gave nothing (AIV-P1-468). */}
      <li>{read('analysedDetail', { skills: ready.columns.length, ...ready.read })}</li>
      <li>
        <ValueBasis basis="observed" label={t('basis.observed')} />
      </li>
    </ul>
  );
}

function Table({ view, onRequestRow }: Pick<EvidenceMatrixProps, 'view' | 'onRequestRow'>) {
  const t = useTranslations('jobEvidence');
  const ready = view.status === 'ready' ? view : null;
  const asks = Boolean(ready?.requests);
  const span = asks ? 7 : 5;
  const selectedCount = ready?.selectedRows.length ?? 0;
  const allTicked = ready !== null && ready.scope > 0 && selectedCount >= ready.scope;
  let body: ReactNode;
  if (view.status === 'error')
    body = (
      <tr>
        <td colSpan={span} className={`${cell} py-6 text-center`}>
          <p role="alert" className="mb-3 text-body text-text">
            {t('error')}
          </p>
          <Button onClick={view.onRetry}>{t('retry')}</Button>
        </td>
      </tr>
    );
  else if (!ready)
    body = Array.from({ length: 5 }, (_, i) => (
      <tr key={i}>
        <td colSpan={span} className={cell}>
          <Skeleton className="h-4" />
        </td>
      </tr>
    ));
  else if (ready.rows.length === 0)
    body = (
      <tr>
        <td colSpan={span} className={`${cell} py-6 text-center text-text-2`}>
          {ready.counts.all === 0 ? t('empty') : t('table.noMatch')}
        </td>
      </tr>
    );
  else
    body = ready.rows.map((row) => (
      <Row key={row.personId} row={row} ready={ready} onRequestRow={onRequestRow} span={span} />
    ));
  return (
    <div className="flex flex-col gap-3">
      <Toolbar
        label={t('filter.toolbar')}
        start={
          <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 pb-2">
            <h3 className="font-display text-card text-text">
              {ready?.filter && ready.filter !== 'all' ? t(`status.${ready.filter}`) : t('table.heading')}
            </h3>
            {ready && asks && (
              <>
                <span aria-live="polite" className="text-meta text-text-2">
                  {t('table.selected', { count: selectedCount })}
                </span>
                {selectedCount > 0 && (
                  <Button variant="ghost" onClick={ready.onClearSelection}>
                    {t('table.clear')}
                  </Button>
                )}
              </>
            )}
          </div>
        }
        end={
          ready && (
            <>
              <ToolbarSearch
                label={t('table.search')}
                value={ready.query}
                onChange={(e) => ready.onQuery(e.target.value)}
              />
              <ToolbarSelect
                label={t('table.sort')}
                value={ready.sort}
                options={SORTS.map((s) => ({ value: s, label: t(s === 'gap' ? 'table.sortGap' : 'table.sortName') }))}
                onValueChange={(value) => ready.onSort(SORTS.find((s) => s === value) ?? 'gap')}
              />
            </>
          )
        }
      />
      <Card flush contentClassName="overflow-x-auto">
        <table aria-busy={view.status === 'loading' || undefined} className="w-full border-collapse text-body">
          <caption className="sr-only">{ready?.sort === 'name' ? t('table.captionByName') : t('caption')}</caption>
          <thead className="bg-surface-subtle text-start text-meta text-text-2">
            <tr>
              {asks && (
                <th scope="col" className={`${cell} w-12 py-0`}>
                  {ready && (
                    <Checkbox
                      checked={allTicked}
                      disabled={ready.scope === 0}
                      onChange={ready.onToggleScope}
                      label={<span className="sr-only">{t('table.selectScope', { count: ready.scope })}</span>}
                      className="w-full justify-center"
                    />
                  )}
                </th>
              )}
              <th scope="col" className={`${cell} text-start font-bold`}>
                {t('candidate')}
              </th>
              <th scope="col" className={`${cell} text-start font-bold max-lg:hidden`}>
                {t('table.cvCoverage')}
              </th>
              <th scope="col" className={`${cell} text-start font-bold max-lg:hidden`}>
                {t('table.backed')}
              </th>
              <th scope="col" className={`${cell} text-start font-bold max-sm:hidden`}>
                {t('skills', { count: ready?.columns.length ?? 0 })}
              </th>
              {asks && (
                <th scope="col" className={`${cell} text-start font-bold max-md:hidden`}>
                  {t('table.status')}
                </th>
              )}
              <th scope="col" className={`${cell} text-end font-bold`}>
                {t('table.next')}
              </th>
            </tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </Card>
      {ready && ready.total > 0 && <Pager ready={ready} />}
    </div>
  );
}

function Row({
  row,
  ready,
  onRequestRow,
  span,
}: {
  row: ScoredRow;
  ready: EvidenceMatrixView;
  onRequestRow: EvidenceMatrixProps['onRequestRow'];
  span: number;
}) {
  const t = useTranslations('jobEvidence');
  const name = row.name ?? t('unnamed');
  const evidence = ready.expanded.get(row.personId);
  const detailId = `evidence-row-${row.personId}`;
  const ticked = ready.selectedRows.some((r) => r.personId === row.personId);
  const status = ready.requests && <RequestStatus row={row} />;
  return (
    <Fragment>
      <tr className="hover:bg-surface-subtle has-checked:bg-surface-subtle">
        {ready.requests && (
          <td className={`${cell} w-12 py-0`}>
            {selectable(ready.columns, row) && (
              <Checkbox
                checked={ticked}
                onChange={() => ready.onToggleRow(row.personId)}
                label={<span className="sr-only">{t('select', { name })}</span>}
                className="w-full justify-center"
              />
            )}
          </td>
        )}
        <td className={`${cell} min-w-48`}>
          <button
            type="button"
            aria-expanded={evidence !== undefined}
            aria-controls={detailId}
            onClick={() => ready.onExpand(row.personId)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control text-start font-bold text-text hover:underline"
          >
            {name}
            <ChevronDown
              aria-hidden="true"
              className={`size-4 shrink-0 text-text-2 transition-transform duration-motion ease-case motion-reduce:transition-none ${evidence ? 'rotate-180' : ''}`}
            />
          </button>
          <span className="block text-meta text-text-2 lg:hidden">
            {t('table.rowFacts', {
              covers: t('percent', { value: row.covers }),
              backed: t('percent', { value: row.backed }),
            })}
          </span>
          <span className="mt-1 block sm:hidden">
            <Squares row={row} columns={ready.columns} />
          </span>
          {status && <span className="mt-1 block md:hidden">{status}</span>}
        </td>
        <td className={`${cell} max-lg:hidden`}>
          <CoversCell row={row} />
        </td>
        <td className={`${cell} max-lg:hidden`}>
          <b className="font-display text-section tabular-nums">{t('percent', { value: row.backed })}</b>
        </td>
        <td className={`${cell} max-sm:hidden`}>
          <Squares row={row} columns={ready.columns} />
        </td>
        {ready.requests && <td className={`${cell} max-md:hidden`}>{status}</td>}
        <td className={`${cell} text-end`}>
          <span className="inline-flex items-center justify-end gap-1">
            {ready.requests && <NextAction row={row} ready={ready} onRequestRow={onRequestRow} />}
            <RowActions
              actions={[
                {
                  id: 'open',
                  label: t('openEvidenceShort'),
                  name: t('openEvidence', { name }),
                  icon: <FileText aria-hidden="true" className="size-4" />,
                  // profileHref builds the path from opaque ids, which typed routes cannot check.
                  link: <Link href={profileHref(row.personId, ready.jobId) as Route} />,
                },
              ]}
            />
          </span>
        </td>
      </tr>
      {evidence && (
        <tr id={detailId}>
          <td colSpan={span} className="border-b border-border p-0">
            <EvidenceRowDetail
              row={row}
              columns={ready.columns}
              jobId={ready.jobId}
              evidence={evidence}
              request={row.request && <RequestText request={row.request} needsMet={row.needsMet} />}
              onRetry={() => ready.onRetryRow(row.personId)}
            />
          </td>
        </tr>
      )}
    </Fragment>
  );
}

/** The row's request state, as an icon and a word, and its line ("Sent Wed 18 Nov · no reply"). */
function RequestStatus({ row }: { row: ScoredRow }) {
  const t = useTranslations('jobEvidence');
  const group = requestGroup(row);
  if (!group || !row.request) return null;
  return (
    <span className="flex flex-col items-start gap-1">
      <Chip tone={STATUS[group].tone} icon={STATUS[group].icon}>
        {t(`status.${group}`)}
      </Chip>
      <span className="text-meta whitespace-nowrap text-text-2">
        <RequestText request={row.request} needsMet={row.needsMet} />
      </span>
    </span>
  );
}

const actionLink = (href: string, label: string, aria: string) => (
  // The paths carry opaque ids, which typed routes cannot check.
  <Link href={href as Route} aria-label={aria} className={buttonClassName('secondary', 'compact')}>
    {label}
  </Link>
);

/** The row's next step, in the flow that already exists for its state. */
function NextAction({
  row,
  ready,
  onRequestRow,
}: {
  row: ScoredRow;
  ready: EvidenceMatrixView;
  onRequestRow: EvidenceMatrixProps['onRequestRow'];
}) {
  const t = useTranslations('jobEvidence');
  const name = row.name ?? t('unnamed');
  const action = nextAction(ready.columns, row);
  const profile = profileHref(row.personId, ready.jobId);
  if (action === 'request')
    return onRequestRow ? (
      // Its name starts with the visible word (WCAG 2.5.3) and names the candidate.
      <Button size="compact" aria-label={t('requestRowName', { name })} onClick={() => onRequestRow(row)}>
        {t('action.request')}
      </Button>
    ) : null;
  // A bounced request is sent again from My desk, after checking the address (AIV-P1-170, AIV-P1-497).
  if (action === 'checkEmail')
    return actionLink('/app#needs-you', t('action.checkEmail'), t('action.checkEmailName', { name }));
  if (action === 'viewStatus') return actionLink(profile, t('action.viewStatus'), t('action.viewStatusName', { name }));
  if (action === 'reviewReply')
    return actionLink(`${profile}#answers`, t('action.reviewReply'), t('action.reviewReplyName', { name }));
  return null;
}

function Pager({ ready }: { ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  const from = ready.page * PAGE_SIZE + 1;
  return (
    <nav
      aria-label={t('table.pages')}
      className="flex flex-wrap items-center justify-between gap-3 text-meta text-text-2"
    >
      <span aria-live="polite">
        {t('table.range', {
          from: Math.min(from, ready.total),
          to: Math.min(from + ready.rows.length - 1, ready.total),
          total: ready.total,
        })}
      </span>
      {ready.pages > 1 && (
        <span className="flex items-center gap-2">
          <Button
            size="iconOnly"
            variant="ghost"
            aria-label={t('table.previous')}
            disabled={ready.page === 0}
            onClick={() => ready.onPage(ready.page - 1)}
          >
            <ChevronLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Button>
          <span>{t('table.page', { page: ready.page + 1, pages: ready.pages })}</span>
          <Button
            size="iconOnly"
            variant="ghost"
            aria-label={t('table.nextPage')}
            disabled={ready.page >= ready.pages - 1}
            onClick={() => ready.onPage(ready.page + 1)}
          >
            <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Button>
        </span>
      )}
    </nav>
  );
}

function Legend() {
  const t = useTranslations('jobEvidence');
  return (
    <ul
      aria-label={t('legend.label')}
      className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-meta text-text-2"
    >
      {(['supported', 'claimed', 'none'] as const).map((state) => (
        <li key={state} className="inline-flex items-center gap-1.5">
          <Square state={state} />
          {t(`legend.${state}`)}
        </li>
      ))}
    </ul>
  );
}

/** "Next: request evidence from N" while anyone has nothing backed (AIV-P1-278), else "Ready for the next step". */
function NextStep({
  ready,
  onRequestUnbacked,
}: {
  ready: EvidenceMatrixView | null;
  onRequestUnbacked: EvidenceMatrixProps['onRequestUnbacked'];
}) {
  const t = useTranslations('jobEvidence');
  if (!ready || (ready.unbacked === 0 && !ready.topReady)) return null;
  return (
    <Card
      as="section"
      aria-labelledby="evidence-next-step"
      className="max-w-[60ch]"
      contentClassName="flex flex-col gap-2.5"
    >
      <h2 id="evidence-next-step" className="font-display text-card text-text">
        {ready.unbacked > 0 ? t('next.unbacked', { count: ready.unbacked }) : t('next.title')}
      </h2>
      {ready.unbacked > 0 ? (
        onRequestUnbacked && (
          <div>
            {/* Its name tells it apart from the title row's "Request evidence" (ticked or drafted requests); it starts
                with the visible words (WCAG 2.5.3). */}
            <Button onClick={onRequestUnbacked} aria-label={t('next.requestLabel')}>
              {t('next.request')}
            </Button>
          </div>
        )
      ) : (
        <>
          <p className="text-body text-text-2">{t('next.body')}</p>
          <div>
            {/* jobPageHref builds the path from the job id, which typed routes cannot check. */}
            <Link href={jobPageHref(ready.jobId, 'candidates') as Route} className={buttonClassName('primary')}>
              {t('next.ranking')}
            </Link>
          </div>
        </>
      )}
    </Card>
  );
}

/** The covered share as a hatched bar with the backed share solid inside it (the score bar's own two marks). */
function CoversCell({ row }: { row: ScoredRow }) {
  const t = useTranslations('jobEvidence');
  return (
    <span className="flex items-center gap-2.5">
      <b className="font-display text-section tabular-nums">{t('percent', { value: row.covers })}</b>
      {/* Decorative: the figure beside it and the Backed column say the same. */}
      <span
        aria-hidden="true"
        className="relative block h-2.5 w-20 rounded-full bg-surface-subtle inset-ring inset-ring-border"
      >
        <span className="score-hatch absolute inset-y-0 start-0 rounded-full" style={{ width: `${row.covers}%` }} />
        <span className="score-solid absolute inset-y-0 start-0 rounded-full" style={{ width: `${row.backed}%` }} />
      </span>
    </span>
  );
}

/** One square per skill, heaviest first; the group's name lists each skill's state for assistive technology. */
function Squares({ row, columns }: { row: ScoredRow; columns: readonly EvidenceColumn[] }) {
  const t = useTranslations('jobEvidence');
  const parts = columns.map((column) => {
    const state = skillState(row.cells[column.competencyId]);
    return { column, state, text: t('skill', { name: column.name, state: t(`legend.${state}`) }) };
  });
  return (
    <span
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- CSS-drawn squares, not an image file; ARIA img names them
      role="img"
      aria-label={t('skillsLabel', { list: parts.map((p) => p.text).join(', ') })}
      className="inline-flex flex-wrap gap-0.75"
    >
      {parts.map((p) => (
        <Square key={p.column.competencyId} state={p.state} title={p.text} />
      ))}
    </span>
  );
}

/** "Sent 18 Nov · no reply", the date in the viewer's workspace time zone. */
function RequestText({ request, needsMet }: { request: RequestLine; needsMet: boolean }) {
  const t = useTranslations('jobEvidence.requestStatus');
  if (request.status === 'none') return t(noRequestKey({ needsMet }));
  if (request.status === 'draft') return t(request.status);
  if (request.undelivered) return t('undelivered');
  return request.sentAt ? t(request.status, { sentAt: new Date(request.sentAt) }) : t('sentUndated');
}

/** Waiting for the scoring guide: no table (nothing is assessed before approval). */
export function EvidenceAwaitingRubric() {
  const t = useTranslations('jobEvidence');
  return (
    <section aria-labelledby="evidence-by-competency" className="flex flex-col gap-1">
      <h2 id="evidence-by-competency" className="font-display text-section text-text">
        {t('summary.title')}
      </h2>
      <p className="text-body text-text-2">{t('awaitingRubric')}</p>
    </section>
  );
}
