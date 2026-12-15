'use client';
// The Evidence stage as master-detail (AIV-P1-553, owner's screenshot of 15 Dec 2026; it replaces the table of
// EvidenceNum.dc.html "4.3b Evidence, numeric"). Deviations from the screenshot:
// - light theme is built as well as the dark one; every request state is an icon and a word, never colour alone;
// - the bars never take the agency colour: solid = backed, hatched = CV only (counted zero in backed), empty = not
//   mentioned, each with its percentage in text;
// - "Not delivered" (AIV-P1-497) is a fourth chip beside the screenshot's own; it carries the warning icon and word;
// - the sort defaults to "Biggest evidence gap first", not "Backed first": the rule is to ask where the gap is biggest;
// - the suggested-question card carries the job's own "ask next" line for the heaviest skill to follow up, in ink, not
//   the assistant's violet: nothing here is written by the assistant (violet is the assistant and nothing else);
// - "Verified" is not a state: a square is Supported, Claimed in the CV or Not mentioned (AGENTS.md 1.6);
// - the ticked-row bulk request, the select-all box, search, the "next step" card and the authorship checks (behind the
//   warning chip) are the table's work-queue features, kept; a draft is opened from its candidate's own action.
// - Hiring owners get no chips, checkboxes, request status, suggested ask or request action (admins' and recruiters').
// - Below tablet width the list is the whole screen and a chosen candidate opens as its own screen with a back arrow.

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, ValueBasis, buttonClassName } from '@credalent/ui';
import { TriangleAlert } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useRef, type ReactNode } from 'react';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { MAX_REQUEST } from '@/features/ranking/domain/selection.ts';
import type { EvidenceMatrixView, ScoredRow } from '../domain/jobEvidence.ts';
import { EvidenceList } from './EvidenceList.tsx';
import { EvidencePanel } from './EvidencePanel.tsx';
import { GROUPS, STATUS } from './RequestStatus.tsx';

type EvidenceMatrixProps = {
  view: { status: 'loading' } | { status: 'error'; onRetry: () => void } | EvidenceMatrixView;
  /** A candidate's "Request evidence" or "View draft": that candidate's draft in the preview, admins and recruiters only. */
  onRequestRow?: ((row: ScoredRow) => void) | undefined;
  /** "Request evidence (n)" for the ticked rows and its preview, for admins and recruiters only; the send checks it again. */
  request?: { count: number; onPreview: () => void; preview: ReactNode } | undefined;
  /** The next step's "Request evidence" for those with nothing backed: a preview that sends nothing (AIV-P1-278). */
  onRequestUnbacked?: (() => void) | undefined;
  /** The warning chip: how many source checks need a look, and the authorship panel it opens. */
  authorship?: { sourceChecks: number; open: boolean; onToggle: () => void } | undefined;
};

export function EvidenceMatrix({ view, request, onRequestUnbacked, onRequestRow, authorship }: EvidenceMatrixProps) {
  const t = useTranslations('jobEvidence');
  const ready = view.status === 'ready' ? view : null;
  const detailOpen = ready?.detailOpen ?? false;
  const activeId = ready?.active?.personId;
  const wasOpen = useRef(false);
  // Below tablet width the list or the detail is hidden: move focus with it, so a keyboard or screen-reader user is
  // not left on a hidden control (WCAG 2.4.3). Not on a wide screen, where both stay on show.
  useEffect(() => {
    const was = wasOpen.current;
    wasOpen.current = detailOpen;
    if (window.matchMedia('(min-width: 64rem)').matches) return;
    if (detailOpen) document.querySelector<HTMLElement>('[data-panel-heading]')?.focus();
    // Only when focus was lost with the hidden detail (Back); a chip pressed meanwhile keeps its own focus.
    else if (was && document.activeElement === document.body)
      document.querySelector<HTMLElement>(`button[data-row="${activeId ?? ''}"]`)?.focus();
  }, [detailOpen, activeId]);
  return (
    <section aria-labelledby="evidence-by-competency" className="flex flex-col gap-4 self-stretch">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="evidence-by-competency" className="font-display text-section text-text">
            {t('summary.title')}
          </h2>
          {ready && <Summary ready={ready} />}
        </div>
        {request && request.count > 0 && (
          <Button variant="primary" onClick={request.onPreview}>
            {t('requestN', { count: request.count })}
          </Button>
        )}
      </div>
      {ready && ready.selectedRows.length > MAX_REQUEST && (
        <p className="text-meta text-text-2">{t('requestCap', { max: MAX_REQUEST })}</p>
      )}
      {request?.preview}
      {ready && <Chips ready={ready} authorship={authorship} />}
      <div className="grid gap-4 lg:grid-cols-[22.5rem_minmax(0,1fr)]">
        <div className={ready?.detailOpen ? 'max-lg:hidden' : ''}>
          <EvidenceList view={view} />
        </div>
        <div className={ready?.detailOpen ? '' : 'max-lg:hidden'}>
          <EvidencePanel view={view} onRequestRow={onRequestRow} />
        </div>
      </div>
      {ready?.active && (
        <p aria-live="polite" className="sr-only">
          {t('list.chosen', { name: ready.active.name ?? t('unnamed') })}
        </p>
      )}
      {ready && <Footer ready={ready} />}
      <NextStep ready={ready} onRequestUnbacked={onRequestUnbacked} />
    </section>
  );
}

/** "10 of 11 CVs assessed · 10 not asked · 1 unsent draft · 0 sent", observed from the CVs and requests. */
function Summary({ ready }: { ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  const { stats } = ready;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-text-2">
      {t('summary.assessed', { count: ready.read.count, total: ready.read.total })}
      {ready.requests && (
        <>
          <span aria-hidden="true">{'·'}</span>
          {t('summary.requests', {
            notAsked: stats.notAsked,
            drafts: stats.drafts,
            sent: stats.waiting + stats.undelivered + stats.replied,
          })}
        </>
      )}
      <ValueBasis basis="observed" label={t('basis.observed')} />
    </p>
  );
}

/** One toggle chip per request state, with its count; the warning chip opens the authorship checks. */
function Chips({ ready, authorship }: { ready: EvidenceMatrixView; authorship: EvidenceMatrixProps['authorship'] }) {
  const t = useTranslations('jobEvidence');
  const unread = ready.read.unread;
  const checks = authorship?.sourceChecks ?? 0;
  if (!ready.requests && !(authorship && unread + checks > 0)) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {ready.requests && (
        <fieldset aria-label={t('summary.cardsLabel')} className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
          {GROUPS.map((group) => {
            const pressed = ready.filter === group;
            const warn = group === 'undelivered' && ready.counts.undelivered > 0;
            return (
              <button
                key={group}
                type="button"
                aria-pressed={pressed}
                onClick={() => ready.onFilter(pressed ? 'all' : group)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-label font-bold transition-colors duration-motion ease-case motion-reduce:transition-none ${
                  warn
                    ? 'border-warn-border bg-warn-bg text-warn-text'
                    : 'border-border bg-surface text-text hover:bg-surface-subtle'
                } ${pressed ? 'inset-ring-2 inset-ring-action' : ''}`}
              >
                {STATUS[group].icon}
                {t(`status.${group}`)}
                <span className="tabular-nums">{t('count', { value: ready.counts[group] })}</span>
              </button>
            );
          })}
        </fieldset>
      )}
      {authorship && unread + checks > 0 && (
        <button
          type="button"
          aria-expanded={authorship.open}
          onClick={authorship.onToggle}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-warn-border bg-warn-bg px-3.5 text-label font-bold text-warn-text"
        >
          <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          {t('summary.checks', {
            unread,
            checks,
            kind: unread > 0 && checks > 0 ? 'both' : unread > 0 ? 'cv' : 'checks',
          })}
        </button>
      )}
    </div>
  );
}

/** "Average across 10 candidates · 33% CV coverage · 8.5% backed · Observed"; "Not yet available" with nobody. */
function Footer({ ready }: { ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  const { stats } = ready;
  const percent = (value: number | null) => (value === null ? t('basis.notAvailable') : t('percentAverage', { value }));
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-text-2">
      {t('footer.average', { count: ready.counts.all })}
      <span aria-hidden="true">{'·'}</span>
      {t('footer.coverage', { value: percent(stats.covers) })}
      <span aria-hidden="true">{'·'}</span>
      {t('footer.backed', { value: percent(stats.backed) })}
      <ValueBasis basis="observed" label={t('basis.observed')} />
    </p>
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
            <Link
              href={jobPageHref(ready.jobId, 'candidates') as Route}
              className={buttonClassName(ready.selectedRows.length > 0 ? 'secondary' : 'primary')}
            >
              {t('next.ranking')}
            </Link>
          </div>
        </>
      )}
    </Card>
  );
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
