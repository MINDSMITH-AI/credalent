'use client';
// The Evidence stage (AIV-P1-105), ported from docs/01-design/artboards/Evidence.dc.html. Deviations:
// - "Request evidence from N" (AIV-P1-107) sits on the section's title row, not in the job header's actions: the
//   header is the job layout's, which a page's data cannot reach. Its preview is the shared evidence request preview,
//   under the title as drawn, with each person's message shown (see EvidenceRequestPreview's own deviations). It is
//   left out for hiring owners, as the request column is, and while nothing is drafted (AIV-P1-333): a disabled button
//   with an instruction pointing back at this page helped nobody.
// - AIV-P1-333: a cell resting on a claim has a compact "Request evidence" under its strength, which the artboard does
//   not draw: it opens that candidate's draft in the shared preview (one request per candidate and job, asking for
//   every claim still open), and nothing is sent until the person confirms. Left out for hiring owners, as the request
//   column is, and on a cell with nothing cited (`requestable`'s shortcut).
// - While any candidate has nothing backed and has not yet been sent a request, the next-step card reads "Next: request
//   evidence from N candidates with nothing backed" with a secondary "Request evidence" (its preview sends nothing until
//   confirmed), in place of "Ready for the next step" and its Calibrate line (AIV-P1-278). Secondary, so the title
//   row's button stays the one primary.
// - A row with no open request reads "Not sent" until something is backed and every mandatory competency
//   meets its need, then "Not needed" (AIV-P1-278); never "Not needed yet" for someone with nothing backed.
// - The "Authorship checks" card is its own panel under this one (AIV-P1-106, features/evidence).
// - Columns carry the rubric's competency names ("LLM systems in production"), not the artboard's short names: the
//   rubric has no short name. "needs N" sits on the same line: DataTable headers are text.
// - The shared StrengthMeter puts its segments beside the word, not above it.
// - A competency with nothing cited reads "No evidence yet", drawn apart from a claim: calling it a claim would invent one.
// - "Ready for the next step" says "Top 10 are assessed", not "assessed and checked" (authorship is the panel under it),
//   and shows only once ten candidates are ranked and every one has something backed (AIV-P1-278). Its line says
//   "Check the ranking, then choose who to interview", not "Calibrate…": Calibrate is blocked in the pilot (AIV-P1-279, AIV-P2-071).
// - The request column is left out for hiring owners: evidence requests are admins' and recruiters'.
// - Waiting for approval reads "Starts after scoring guide approval" (the code's one name, DESIGN.md), not "rubric".
// - A request line has no "· reminded <date>": no reminder is recorded until the follow-up worker (AIV-P1-040).
// - The first 7 rows show, then "Show all N", as on the ranking: lower-ranked candidates stay reachable (AGENTS.md 1.5).
// - Competency columns are start-aligned, as DataTable aligns every column, not centred.

import { useTranslations } from '@credalent/i18n/react';
import { Button, DataTable, IconButton, StrengthMeter, buttonClassName, type DataTableColumn } from '@credalent/ui';
import { MailQuestion } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { competencyAnchor, profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import {
  noRequestKey,
  requestable,
  type EvidenceColumn,
  type EvidenceMatrixView,
  type EvidenceRow,
  type RequestLine,
} from '../domain/jobEvidence.ts';

type EvidenceMatrixProps = {
  view: { status: 'loading' } | { status: 'error'; onRetry: () => void } | EvidenceMatrixView;
  /** A cell's "Request evidence" (AIV-P1-333), for admins and recruiters only; the draft checks it again. */
  onRequestCell?: ((row: EvidenceRow) => void) | undefined;
  /** "Request evidence from N" and its preview, for admins and recruiters only; the send checks it again. */
  request?: { count: number; onPreview: () => void; preview: ReactNode } | undefined;
  /** The next step's "Request evidence" for those with nothing backed: a preview that sends nothing (AIV-P1-278). */
  onRequestUnbacked?: (() => void) | undefined;
};

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const nameCell = (row: EvidenceRow) => <NameCell row={row} />;
const strengthCell =
  (jobId: string, column: EvidenceColumn, onRequest: ((row: EvidenceRow) => void) | undefined) =>
  (row: EvidenceRow) => <StrengthCell row={row} jobId={jobId} column={column} onRequest={onRequest} />;
// Only the short "Not sent" / "Not needed" text stays on one line; "Sent 18 Nov · no reply" may wrap.
const requestClass = (status: string) => (status === 'none' ? 'whitespace-nowrap text-text-2' : 'text-text-2');
const requestCell = (row: EvidenceRow) =>
  row.request ? (
    <span className={requestClass(row.request.status)}>
      <RequestText request={row.request} needsMet={row.needsMet} />
    </span>
  ) : null;

export function EvidenceMatrix({ view, request, onRequestUnbacked, onRequestCell }: EvidenceMatrixProps) {
  const t = useTranslations('jobEvidence');
  const ready = view.status === 'ready' ? view : null;
  const columns: DataTableColumn<EvidenceRow>[] = [
    { id: 'candidate', header: t('candidate'), cell: nameCell },
    ...(ready?.columns ?? []).map((column) => ({
      id: column.competencyId,
      header: t('column', { name: column.name, needed: column.needed }),
      cell: strengthCell(ready?.jobId ?? '', column, onRequestCell),
    })),
    ...(ready?.requests ? [{ id: 'request', header: t('request'), cell: requestCell }] : []),
  ];

  return (
    <section aria-labelledby="evidence-by-competency" className="flex flex-col gap-4 self-stretch">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="evidence-by-competency" className="font-display text-section text-text">
            {t('title')}
          </h2>
          <p className="max-w-[80ch] text-body text-text-2">{t('intro')}</p>
        </div>
        {request && request.count > 0 && (
          <Button variant="primary" onClick={request.onPreview}>
            {t('requestFrom', { count: request.count })}
          </Button>
        )}
      </div>
      {request?.preview}
      <DataTable
        caption={t('caption')}
        columns={columns}
        rows={ready?.rows ?? []}
        getRowId={(row) => row.personId}
        emptyMessage={t('empty')}
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
        {...(ready &&
          ready.total > 0 && {
            footer: (
              <>
                <span>
                  {t('showing', {
                    shown: ready.rows.length,
                    total: ready.total,
                    thinnest: ready.thinnest ? 'yes' : 'no',
                    name: ready.thinnest?.column.name ?? '',
                    backed: ready.thinnest?.backed ?? 0,
                    top: ready.thinnest?.top ?? 0,
                  })}
                </span>
                {ready.rows.length < ready.total && (
                  <Button size="compact" onClick={ready.onShowAll}>
                    {t('showAll', { count: ready.total })}
                  </Button>
                )}
              </>
            ),
          })}
        {...(view.status === 'error' && {
          error: { message: t('error'), retryLabel: t('retry'), onRetry: view.onRetry },
        })}
      />
      {ready && ready.unbacked > 0 ? (
        <section
          aria-labelledby="evidence-next-step"
          className="flex max-w-[60ch] flex-col gap-2.5 rounded-card border border-border bg-surface p-5 shadow-1"
        >
          <h2 id="evidence-next-step" className="font-display text-card text-text">
            {t('next.unbacked', { count: ready.unbacked })}
          </h2>
          <p className="text-body text-text-2">{t('next.unbackedBody')}</p>
          {onRequestUnbacked && (
            <div>
              {/* Its name tells it apart from the title row's "Request evidence" (drafted requests); it starts with the
                  visible words (WCAG 2.5.3). */}
              <Button onClick={onRequestUnbacked} aria-label={t('next.requestLabel')}>
                {t('next.request')}
              </Button>
            </div>
          )}
        </section>
      ) : (
        ready?.topReady && (
          <section
            aria-labelledby="evidence-next-step"
            className="flex max-w-[60ch] flex-col gap-2.5 rounded-card border border-border bg-surface p-5 shadow-1"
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
          </section>
        )
      )}
    </section>
  );
}

function NameCell({ row }: { row: EvidenceRow }) {
  const t = useTranslations('jobEvidence');
  return <span className="font-semibold">{row.name ?? t('unnamed')}</span>;
}

/**
 * The strength word, linked to that competency's evidence on the candidate's profile for this job (AIV-P1-045), and
 * under a cell resting on a claim, "Request evidence" (AIV-P1-333).
 */
function StrengthCell({
  row,
  jobId,
  column,
  onRequest,
}: {
  row: EvidenceRow;
  jobId: string;
  column: EvidenceColumn;
  onRequest: ((row: EvidenceRow) => void) | undefined;
}) {
  const t = useTranslations('jobEvidence');
  const tStrength = useTranslations('evidence.strength');
  const strength = row.cells[column.competencyId] ?? null;
  const word = tStrength(strength ?? 'none');
  const name = row.name ?? t('unnamed');
  const link = (
    // profileHref builds the path from opaque ids, which typed routes cannot check.
    <Link
      href={`${profileHref(row.personId, jobId)}#${competencyAnchor(column.competencyId)}` as Route}
      aria-label={t('cell', { name, competency: column.name, strength: word })}
      className="inline-flex min-h-10 items-center rounded-control px-1 hover:bg-surface-subtle"
    >
      {/* A claim draws a hatched segment, nothing cited an empty meter with a dash: both zero, neutral ink (AGENTS.md 1.6). */}
      <StrengthMeter strength={strength ?? 'none'} label={word} />
    </Link>
  );
  if (!onRequest || !requestable(strength)) return link;
  return (
    <span className="flex flex-col items-start gap-1">
      {link}
      {/* The mail icon is the "request evidence" action everywhere; its name says whose cell it is. */}
      <IconButton
        label={t('requestCellShort')}
        aria-label={t('requestCell', { name, competency: column.name })}
        icon={<MailQuestion aria-hidden="true" className="size-4" />}
        onClick={() => onRequest(row)}
      />
    </span>
  );
}

/** "Sent 18 Nov · no reply", the date in the viewer's workspace time zone. */
function RequestText({ request, needsMet }: { request: RequestLine; needsMet: boolean }) {
  const t = useTranslations('jobEvidence.requestStatus');
  if (request.status === 'none') return t(noRequestKey({ needsMet }));
  if (request.status === 'draft') return t(request.status);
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
