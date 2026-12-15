'use client';
// The chosen candidate's evidence (AIV-P1-553): coverage split three ways, the one next action for their request state,
// what to ask, then their skills (follow up first, then backed by work), each opening to its cited evidence. The
// request itself is the shared preview: nothing here sends anything.

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Skeleton, buttonClassName } from '@credalent/ui';
import { ArrowLeft, ChevronDown, CircleHelp } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useId, useState } from 'react';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import {
  nextAction,
  skillGroups,
  skillState,
  triSplit,
  type EvidenceColumn,
  type EvidenceMatrixView,
  type ScoredRow,
} from '../domain/jobEvidence.ts';
import { initials as initialsOf } from '@/features/shell/domain/shell.ts';
import { CoverageBar } from './CoverageBar.tsx';
import { SkillEvidence, Square } from './EvidenceRowDetail.tsx';
import { RequestChip, RequestText } from './RequestStatus.tsx';

type PanelProps = {
  view: { status: 'loading' } | { status: 'error'; onRetry: () => void } | EvidenceMatrixView;
  /** The "Request evidence" / "View draft" action: that candidate's own draft in the preview, admins and recruiters only. */
  onRequestRow?: ((row: ScoredRow) => void) | undefined;
};

export function EvidencePanel({ view, onRequestRow }: PanelProps) {
  if (view.status === 'loading') return <Skeleton className="h-96" />;
  if (view.status === 'error' || !view.active) return null;
  return <Candidate ready={view} row={view.active} onRequestRow={onRequestRow} />;
}

function Candidate({
  ready,
  row,
  onRequestRow,
}: {
  ready: EvidenceMatrixView;
  row: ScoredRow;
  onRequestRow: PanelProps['onRequestRow'];
}) {
  const t = useTranslations('jobEvidence');
  const name = row.name ?? t('unnamed');
  const split = triSplit(row);
  const groups = skillGroups(ready.columns, row);
  const ask = ready.requests ? groups.followUp[0] : undefined;
  return (
    <Card as="article" aria-label={name} flush className="min-w-0" contentClassName="flex flex-col">
      <div className="flex flex-col gap-4 p-5">
        <Button variant="ghost" size="compact" className="self-start lg:hidden" onClick={ready.onBack}>
          <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
          {t('panel.back')}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-subtle font-bold text-text inset-ring inset-ring-border"
            >
              {initialsOf(row.name ?? '') || '?'}
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h3 tabIndex={-1} data-panel-heading className="font-display text-card text-text">
                {name}
              </h3>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-text-2">
                {ready.requests && row.request && (
                  <>
                    <RequestChip row={row} />
                    <RequestText request={row.request} needsMet={row.needsMet} />
                    <span aria-hidden="true">{'·'}</span>
                  </>
                )}
                {t('panel.coverage', { value: row.covers })}
              </p>
            </div>
          </div>
          {ready.requests && <Action row={row} ready={ready} onRequestRow={onRequestRow} />}
        </div>
        <div className="flex flex-col gap-2">
          <CoverageBar row={row} className="h-2.5" />
          <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-meta text-text-2">
            {(
              [
                ['supported', 'backed'],
                ['claimed', 'cvOnly'],
                ['none', 'unmentioned'],
              ] as const
            ).map(([state, key]) => (
              <li key={key} className="inline-flex items-center gap-1.5">
                <Square state={state} />
                {t(`panel.split.${key}`, { value: split[key] })}
              </li>
            ))}
          </ul>
        </div>
        {ask && (
          <div className="flex gap-3 rounded-control bg-surface-subtle p-4">
            <CircleHelp aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-text-2" />
            <div className="flex flex-col gap-1">
              <b className="text-text">{t('panel.ask', { name: ask.name })}</b>
              <p className="text-body text-text-2">{t('detail.askNext', { name: ask.name })}</p>
            </div>
          </div>
        )}
      </div>
      {/* Keyed on the candidate so opened skills close when another is chosen. */}
      <div key={row.personId} className="flex flex-col">
        {groups.followUp.length > 0 && (
          <Group
            title={t('panel.followUp', { count: groups.followUp.length })}
            columns={groups.followUp}
            row={row}
            ready={ready}
          />
        )}
        {groups.backed.length > 0 && (
          <Group
            title={t('panel.backedByWork', { count: groups.backed.length })}
            columns={groups.backed}
            row={row}
            ready={ready}
          />
        )}
      </div>
      <div className="border-t border-border p-4">
        {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
        <Link
          href={profileHref(row.personId, ready.jobId) as Route}
          className="inline-flex min-h-11 items-center text-label text-action-text underline"
        >
          {t('detail.profile')}
        </Link>
      </div>
    </Card>
  );
}

const actionLink = (href: string, label: string, aria: string, primary: boolean) => (
  // The paths carry opaque ids, which typed routes cannot check.
  <Link href={href as Route} aria-label={aria} className={buttonClassName(primary ? 'primary' : 'secondary')}>
    {label}
  </Link>
);

/** The one next step for the candidate's request state, in the flow that already exists for it. */
function Action({
  row,
  ready,
  onRequestRow,
}: {
  row: ScoredRow;
  ready: EvidenceMatrixView;
  onRequestRow: PanelProps['onRequestRow'];
}) {
  const t = useTranslations('jobEvidence');
  const name = row.name ?? t('unnamed');
  const action = nextAction(ready.columns, row);
  const profile = profileHref(row.personId, ready.jobId);
  // One primary button per view: the bulk "Request evidence (n)" takes it while rows are ticked, and the next-step card
  // (its request or ranking button) while it shows.
  const primary = ready.selectedRows.length === 0 && ready.unbacked === 0 && !ready.topReady;
  if (action === 'request' || action === 'viewDraft')
    return onRequestRow ? (
      // Its name starts with the visible words (WCAG 2.5.3) and names the candidate.
      <Button
        variant={primary ? 'primary' : 'secondary'}
        aria-label={t(action === 'request' ? 'action.requestName' : 'action.viewDraftName', { name })}
        onClick={() => onRequestRow(row)}
      >
        {t(action === 'request' ? 'action.request' : 'action.viewDraft')}
      </Button>
    ) : null;
  // A bounced request is sent again from My desk, after checking the address (AIV-P1-170, AIV-P1-497).
  if (action === 'checkEmail')
    return actionLink('/app#needs-you', t('action.checkEmail'), t('action.checkEmailName', { name }), primary);
  if (action === 'viewStatus')
    return actionLink(profile, t('action.viewStatus'), t('action.viewStatusName', { name }), primary);
  if (action === 'reviewReply')
    return actionLink(`${profile}#answers`, t('action.reviewReply'), t('action.reviewReplyName', { name }), primary);
  return null;
}

function Group({
  title,
  columns,
  row,
  ready,
}: {
  title: string;
  columns: readonly EvidenceColumn[];
  row: ScoredRow;
  ready: EvidenceMatrixView;
}) {
  const t = useTranslations('jobEvidence');
  return (
    <section className="border-t border-border">
      <h4 className="flex items-center justify-between bg-surface-subtle px-5 py-2.5 text-label font-bold text-text">
        {title}
        <span className="text-meta font-bold text-text-2">{t('panel.weight')}</span>
      </h4>
      <ul className="m-0 flex list-none flex-col p-0">
        {columns.map((column) => (
          <Skill key={column.competencyId} column={column} row={row} ready={ready} />
        ))}
      </ul>
    </section>
  );
}

function Skill({ column, row, ready }: { column: EvidenceColumn; row: ScoredRow; ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  const [open, setOpen] = useState(false);
  const detail = useId();
  const state = skillState(row.cells[column.competencyId]);
  return (
    <li className="border-t border-border first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detail}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-3 px-5 py-2 text-start"
      >
        <b className="min-w-0 flex-1 text-text">{column.name}</b>
        <span className="inline-flex items-center gap-1.5 text-meta text-text-2">
          <Square state={state} />
          {t(`legend.${state}`)}
        </span>
        <span className="w-12 text-end tabular-nums text-text">{t('percent', { value: column.weightPercent })}</span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 text-text-2 transition-transform duration-motion ease-case motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div id={detail} className="px-5 pb-4">
          <SkillEvidence
            row={row}
            column={column}
            evidence={ready.evidence}
            onRetry={() => ready.onRetryRow(row.personId)}
          />
        </div>
      )}
    </li>
  );
}
