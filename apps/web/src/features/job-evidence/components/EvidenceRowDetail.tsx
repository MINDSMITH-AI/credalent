'use client';
// An opened row of the Evidence table (Evidence redesign, Dec 2026): every competency of the job, heaviest first, with
// what backs it (the profile's StrengthMeter and ProvenanceTag through `Standing`), the CV's claims (counted zero), what
// is missing and what to ask next, its sources, and where the row's request stands. The cards are the profile's own
// (`evidenceCards`), read when the row opens; nothing here computes or changes a score. Deviations from the reference:
// - it lists each competency's state and cited lines, not the reference's two-column "Claim only / Not mentioned"
//   grid, so a backed competency shows its evidence too;
// - "request history" is the open request's line (status and date): no earlier requests are read for the page; the
//   profile holds the rest, linked here.

import { LimitLine, SourceChipLink, Standing } from '@/features/evidence-profile';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Skeleton } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  skillState,
  type EvidenceColumn,
  type RowEvidence,
  type ScoredRow,
  type SkillState,
} from '../domain/jobEvidence.ts';

// Supported is the score colour, a claim hatched (as the score bar's claim stripe), not mentioned empty.
const squareClass: Record<SkillState, string> = {
  supported: 'score-solid',
  claimed: 'score-hatch',
  none: 'border border-border-strong bg-surface',
};
/** One skill's square, shared by the table, its legend and an opened row. */
export const Square = ({ state, title }: { state: SkillState; title?: string }) => (
  <i title={title} className={`inline-block size-3.25 shrink-0 rounded-xs ${squareClass[state]}`} />
);

export function EvidenceRowDetail({
  row,
  columns,
  jobId,
  evidence,
  request,
  onRetry,
}: {
  row: ScoredRow;
  columns: readonly EvidenceColumn[];
  jobId: string;
  evidence: RowEvidence;
  /** The row's request line, already worded; absent for a member who may not read requests. */
  request: ReactNode;
  onRetry: () => void;
}) {
  const t = useTranslations('jobEvidence');
  return (
    <div className="flex flex-col gap-4 bg-surface-subtle px-6 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h3 className="font-display text-card text-text">{t('detail.title')}</h3>
        {request && (
          <p className="text-meta text-text-2">
            {t('detail.request')} {request}
          </p>
        )}
        {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
        <Link href={profileHref(row.personId, jobId) as Route} className="text-label text-action underline">
          {t('detail.profile')}
        </Link>
      </div>
      {evidence.status === 'loading' && (
        <div className="flex flex-col gap-2">
          <output className="sr-only">{t('detail.loading')}</output>
          <Skeleton className="h-4" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      )}
      {evidence.status === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <span className="text-body text-text-2">{t('detail.error')}</span>
          <Button size="compact" onClick={onRetry}>
            {t('retry')}
          </Button>
        </div>
      )}
      {evidence.status === 'ready' && (
        <ul className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
          {columns.map((column) => {
            const state = skillState(row.cells[column.competencyId]);
            const card = evidence.cards.find((c) => c.competencyId === column.competencyId);
            const backing = card?.items.filter((i) => i.highlighted) ?? [];
            const claims = card?.items.filter((i) => !i.highlighted && i.own?.provenance === 'claim') ?? [];
            // Inspected work that does not reach the needed level is not a claim: it has its own label.
            const inspected = card?.items.filter((i) => !i.highlighted && i.own?.provenance !== 'claim') ?? [];
            return (
              <li key={column.competencyId} className="flex min-w-0 flex-col gap-2 border-t border-border pt-3">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <b className="text-text">{column.name}</b>
                  <span className="inline-flex items-center gap-1.5 text-meta text-text-2">
                    <Square state={state} />
                    {t(`legend.${state}`)}
                  </span>
                  <span className="text-meta text-text-2">{t('detail.weight', { value: column.weightPercent })}</span>
                </span>
                {card?.lead && (
                  <span className="flex flex-wrap items-center gap-2">
                    <Standing {...card.lead} />
                  </span>
                )}
                {backing.length > 0 && <Lines title={t('detail.supported')} items={backing} />}
                {inspected.length > 0 && <Lines title={t('detail.inspected')} items={inspected} />}
                {claims.length > 0 && <Lines title={t('detail.claims')} items={claims} />}
                {state === 'none' && <p className="text-meta text-text-2">{t('detail.missing')}</p>}
                {state !== 'supported' && (
                  <p className="text-meta text-text">{t('detail.askNext', { name: column.name })}</p>
                )}
                {card && card.sources.length > 0 && (
                  <p className="flex flex-wrap gap-x-3 gap-y-1 text-meta text-text-2">
                    <span>{t('detail.sources')}</span>
                    {card.sources.map((chip) => (
                      <span key={chip.key}>
                        <SourceChipLink chip={chip} />
                      </span>
                    ))}
                  </p>
                )}
                {card && <LimitLine card={card} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

type Item = { id: string; excerpt: string; source?: string };

/** Cited lines under a label, each with where it was read. Quoted as written; never highlighted here. */
function Lines({ title, items }: { title: string; items: Item[] }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-meta font-bold text-text-2">{title}</span>
      <ul className="flex flex-col gap-1 text-body text-text">
        {items.map((item) => (
          <li key={item.id} className="min-w-0 break-words">
            {item.excerpt}
            {item.source && <span className="block text-meta text-text-2">{item.source}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
