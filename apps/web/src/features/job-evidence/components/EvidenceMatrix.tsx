'use client';
// The Evidence stage, redesigned (owner, Dec 2026) from docs/01-design/artboards/EvidenceNum.dc.html, "4.3b Evidence,
// numeric". It replaces the strength-word matrix of AIV-P1-105 (Evidence.dc.html). Deviations:
// - a fifth filter, "Not delivered" (AIV-P1-497), beside the artboard's four: a bounced request is counted apart from
//   "waiting", and the recruiter needs to reach those rows;
// - "Verified" square left out: no verified level exists, and nothing is called verified without a second independent
//   source (AGENTS.md 1.6). A square is Supported (Supporting or better), Claimed in the CV (a claim) or Not mentioned.
// - Authorship column left out: there is no job-wide authorship read; the panel under this one (AIV-P1-106) has it.
// - "Walk through live" and the per-row reminder buttons are not drawn: a reminder has no action yet (AIV-P1-040), and
//   "walk through live" would open the same draft as the mail button (the Authorship panel under the table has it).
// - "Request evidence from N" sits on the section's title row, not beside the page title (the job layout's header).
// - The request line is plain text with no status icon or info/ok colour (status colour needs icon and word; a later pass).
// - Column-header tooltips are not ported (a hover is no help on touch); the footer says what the figures count.
// - Copy: "Not asked" reads "Not sent" or "Not needed" (AIV-P1-278), "work we checked" reads "work that can be inspected",
//   and the page subtitle is the section intro. A row links to the candidate's profile, not to one competency's card.
// - "Backed" is the weighted share of skills with Supporting work or better; it is not the ranking's backed score, which
//   also reads each skill's level against its need.
// - "Proof by skill" and the "Authorship checks" card beside it are not drawn as the artboard has them: the second is the
//   panel under the table (features/evidence); a per-skill backed count is a later ticket.
// - The four stat tiles are the shared Kpi (ink only, with a value-basis marker), not the artboard's orange tile.
// - The filters are the shared FilterTabs (one Tab stop, arrow keys), not four pressed buttons; the stage bar and the
//   page title are the job layout's, not this page's.
// - "CV covers", "Backed" and "To verify" are computed in the browser from the rubric weights and each cell's strength
//   (`coverage`); a claim counts zero in Backed (AGENTS.md 1.6). They never feed ranking. The bar is drawn here: the
//   score bar's track is not exported and its caption does not fit two figure columns.
// - Checkboxes, "Request evidence from N" (the selected rows, else the drafted ones) and each row's mail button open the
//   shared evidence request preview; nothing is sent until the person confirms. Hiring owners get no checkboxes, filters,
//   request tiles, request column or mail buttons (evidence requests are admins' and recruiters').
// - The table shows every candidate, biggest gap first (ties in ranking order); it scrolls sideways inside its box on a
//   phone. The mail button shows only while no request is sent.
// - A row with no open request reads "Not sent" until something is backed and every mandatory need is met, then "Not
//   needed" (AIV-P1-278); a request line has no "reminded" date until the follow-up worker (AIV-P1-040).
// - While candidates have nothing backed and have not been sent a request, the next-step card says so (AIV-P1-278);
//   "Ready for the next step" shows only with ten ranked and every one with something backed.
// - Waiting for approval reads "Starts after scoring guide approval" (the code's one name, DESIGN.md), not "rubric".
// - AIV-P1-466: a row's mail button shows for every candidate not yet asked with a competency resting on a claim or with
//   nothing on file (`needsRequest`), not only for claim holders.
// - AIV-P1-468: the "CV covers" tile states how many CVs were read against the competencies and how many could not be
//   read ("3 of 4 read against the 8 competencies · 1 could not be read"); the artboard's tile has no detail line.

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  DataTable,
  FilterTabs,
  Toolbar,
  RowActions,
  Kpi,
  buttonClassName,
  type DataTableColumn,
} from '@credalent/ui';
import { FileText, MailQuestion } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { MAX_REQUEST } from '@/features/ranking/domain/selection.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import {
  FILTERS,
  needsRequest,
  noRequestKey,
  requestGroup,
  skillState,
  type EvidenceColumn,
  type EvidenceMatrixView,
  type RequestLine,
  type ScoredRow,
  type SkillState,
} from '../domain/jobEvidence.ts';

type EvidenceMatrixProps = {
  view: { status: 'loading' } | { status: 'error'; onRetry: () => void } | EvidenceMatrixView;
  /** A row's mail button (not yet asked): that candidate's draft in the preview, for admins and recruiters only. */
  onRequestRow?: ((row: ScoredRow) => void) | undefined;
  /** "Request evidence from N" and its preview, for admins and recruiters only; the send checks it again. */
  request?: { count: number; onPreview: () => void; preview: ReactNode } | undefined;
  /** The next step's "Request evidence" for those with nothing backed: a preview that sends nothing (AIV-P1-278). */
  onRequestUnbacked?: (() => void) | undefined;
};

// Supported is the score colour, a claim hatched (as the score bar's claim stripe), not mentioned empty.
const squareClass: Record<SkillState, string> = {
  supported: 'score-solid',
  claimed: 'score-hatch',
  none: 'border border-border-strong bg-surface',
};
const Square = ({ state, title }: { state: SkillState; title?: string }) => (
  <i title={title} className={`inline-block size-3.25 rounded-xs ${squareClass[state]}`} />
);

type T = ReturnType<typeof useTranslations<'jobEvidence'>>;

/** The table's columns, built outside the component so each cell renderer is stable across renders. */
function evidenceColumns(
  t: T,
  ready: EvidenceMatrixView | null,
  onRequestRow: ((row: ScoredRow) => void) | undefined,
): DataTableColumn<ScoredRow>[] {
  const jobId = ready?.jobId ?? '';
  // profileHref builds the path from opaque ids, which typed routes cannot check.
  const profile = (row: ScoredRow) => profileHref(row.personId, jobId) as Route;
  const nameOf = (row: ScoredRow) => row.name ?? t('unnamed');
  return [
    {
      id: 'candidate',
      header: t('candidate'),
      cell: (row) => (
        <Link href={profile(row)} className="font-bold text-text hover:underline">
          {nameOf(row)}
        </Link>
      ),
    },
    { id: 'covers', header: t('covers'), cell: (row) => <CoversCell row={row} /> },
    {
      id: 'backed',
      header: t('backed'),
      cell: (row) => <b className="font-display text-section tabular-nums">{t('percent', { value: row.backed })}</b>,
    },
    {
      id: 'toVerify',
      header: t('toVerify'),
      cell: (row) => (
        <span className="tabular-nums">
          <b className="font-display text-section">{row.toVerify}</b>{' '}
          <span className="text-meta text-text-2">{t('pts')}</span>
        </span>
      ),
    },
    {
      id: 'skills',
      header: t('skills', { count: ready?.columns.length ?? 0 }),
      cell: (row) => <Squares row={row} columns={ready?.columns ?? []} />,
    },
    ...(ready?.requests
      ? [
          {
            id: 'request',
            header: t('request'),
            cell: (row: ScoredRow) =>
              row.request && (
                <span className={requestGroup(row) === 'notAsked' ? 'whitespace-nowrap text-text-2' : 'text-text-2'}>
                  <RequestText request={row.request} needsMet={row.needsMet} />
                </span>
              ),
          },
        ]
      : []),
    {
      id: 'actions',
      actions: true,
      header: t('actions'),
      cell: (row) => (
        <RowActions
          actions={[
            // Every row with a claim or a competency nothing on file speaks to (AIV-P1-466): the draft asks about it.
            ...(onRequestRow && requestGroup(row) === 'notAsked' && needsRequest(ready?.columns ?? [], row)
              ? [
                  {
                    id: 'request',
                    label: t('requestRow'),
                    name: t('requestRowName', { name: nameOf(row) }),
                    icon: <MailQuestion aria-hidden="true" className="size-4" />,
                    onClick: () => onRequestRow(row),
                  },
                ]
              : []),
            {
              id: 'open',
              label: t('openEvidenceShort'),
              name: t('openEvidence', { name: nameOf(row) }),
              icon: <FileText aria-hidden="true" className="size-4" />,
              link: <Link href={profile(row)} />,
            },
          ]}
        />
      ),
    },
  ];
}

export function EvidenceMatrix({ view, request, onRequestUnbacked, onRequestRow }: EvidenceMatrixProps) {
  const t = useTranslations('jobEvidence');
  const ready = view.status === 'ready' ? view : null;
  const columns = evidenceColumns(t, ready, onRequestRow);

  return (
    <section aria-labelledby="evidence-by-competency" className="flex flex-col gap-4 self-stretch">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="evidence-by-competency" className="font-display text-section text-text">
            {t('title')}
          </h2>
        </div>
        {request && request.count > 0 && (
          <Button variant="primary" onClick={request.onPreview}>
            {t('requestFrom', { count: request.count })}
          </Button>
        )}
      </div>
      {ready && ready.selectedIds.length > MAX_REQUEST && (
        <p className="text-meta text-text-2">{t('requestCap', { max: MAX_REQUEST })}</p>
      )}
      {request?.preview}
      {ready && <Stats ready={ready} />}
      <div className="flex flex-col gap-3">
        {ready?.requests && (
          <Toolbar
            label={t('filter.toolbar')}
            start={
              <FilterTabs
                bare
                label={t('filter.label')}
                value={ready.filter}
                onValueChange={(value) => ready.onFilter(FILTERS.find((f) => f === value) ?? 'all')}
                tabs={FILTERS.map((f) => ({ value: f, label: t(`filter.${f}`), count: ready.counts[f] }))}
              />
            }
          />
        )}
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
      </div>
      <DataTable
        caption={t('caption')}
        columns={columns}
        rows={ready?.rows ?? []}
        getRowId={(row) => row.personId}
        emptyMessage={t('empty')}
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
        {...(ready &&
          request && {
            selection: {
              selectedIds: ready.selectedIds,
              onSelectedIdsChange: ready.onSelectedIds,
              allLabel: t('selectAll', { count: ready.rows.length }),
              rowLabel: (row: ScoredRow) => t('select', { name: row.name ?? t('unnamed') }),
            },
          })}
        {...(view.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
      />
      {ready && ready.unbacked > 0 ? (
        <Card
          as="section"
          aria-labelledby="evidence-next-step"
          className="max-w-[60ch]"
          contentClassName="flex flex-col gap-2.5"
        >
          <h2 id="evidence-next-step" className="font-display text-card text-text">
            {t('next.unbacked', { count: ready.unbacked })}
          </h2>
          {onRequestUnbacked && (
            <div>
              {/* Its name tells it apart from the title row's "Request evidence" (drafted requests); it starts with the
                  visible words (WCAG 2.5.3). */}
              <Button onClick={onRequestUnbacked} aria-label={t('next.requestLabel')}>
                {t('next.request')}
              </Button>
            </div>
          )}
        </Card>
      ) : (
        ready?.topReady && (
          <Card
            as="section"
            aria-labelledby="evidence-next-step"
            className="max-w-[60ch]"
            contentClassName="flex flex-col gap-2.5"
          >
            <h2 id="evidence-next-step" className="font-display text-card text-text">
              {t('next.title')}
            </h2>
            <p className="text-body text-text-2">{t('next.body')}</p>
            <div>
              {/* jobPageHref builds the path from the job id, which typed routes cannot check. */}
              <Link href={jobPageHref(ready.jobId, 'candidates') as Route} className={buttonClassName('primary')}>
                {t('next.ranking')}
              </Link>
            </div>
          </Card>
        )
      )}
    </section>
  );
}

/** Four tiles, each with its basis: observed from the CVs and requests, or "not yet available" with no candidates. */
function Stats({ ready }: { ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  const read = useTranslations('ranking.simple');
  const { stats } = ready;
  const basis = {
    basis: 'observed',
    basisLabel: t('basis.observed'),
    notAvailableLabel: t('basis.notAvailable'),
  } as const;
  const percent = (value: number | null) => (value === null ? null : t('percentAverage', { value }));
  return (
    <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
      <Kpi
        {...basis}
        label={t('stat.covers')}
        value={percent(stats.covers)}
        // The job never says every CV was read when one gave nothing (AIV-P1-468).
        detail={read('analysedDetail', { skills: ready.columns.length, ...ready.read })}
      />
      <Kpi {...basis} label={t('stat.backed')} value={percent(stats.backed)} />
      {ready.requests && (
        <>
          <Kpi
            {...basis}
            label={t('stat.notAsked')}
            value={t('count', { value: stats.notAsked })}
            detail={t('stat.notAskedDetail')}
          />
          <Kpi
            {...basis}
            label={t('stat.sent')}
            value={t('count', { value: stats.waiting + stats.undelivered + stats.replied })}
            detail={t('stat.sentDetail', {
              replied: stats.replied,
              waiting: stats.waiting,
              undelivered: stats.undelivered,
            })}
          />
        </>
      )}
    </div>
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
        className="relative block h-2.5 w-27.5 rounded-full bg-surface-subtle inset-ring inset-ring-border"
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
      className="inline-flex gap-0.75"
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

/** Waiting for the scoring guide: no matrix (nothing is assessed before approval). */
export function EvidenceAwaitingRubric() {
  const t = useTranslations('jobEvidence');
  return (
    <section aria-labelledby="evidence-by-competency" className="flex flex-col gap-1">
      <h2 id="evidence-by-competency" className="font-display text-section text-text">
        {t('title')}
      </h2>
      <p className="text-body text-text-2">{t('awaitingRubric')}</p>
    </section>
  );
}
