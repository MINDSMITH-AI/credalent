'use client';
// One opened skill of the Evidence panel (AIV-P1-553): what backs it (the profile's StrengthMeter and ProvenanceTag
// through `Standing`), the CV's claims (counted zero), what is missing and what to ask next, and its sources. The cards
// are the profile's own (`evidenceCards`), read when the candidate is chosen; nothing here computes or changes a score.
// Deviation: it lists the state and the cited lines, not a two-column "Claim only / Not mentioned" grid, so a backed
// skill shows its evidence too.

import { LimitLine, SourceChipLink, Standing } from '@/features/evidence-profile';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Skeleton } from '@credalent/ui';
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

/** The evidence behind one skill of the chosen candidate, inside its opened row. */
export function SkillEvidence({
  row,
  column,
  evidence,
  onRetry,
}: {
  row: Pick<ScoredRow, 'cells'>;
  column: EvidenceColumn;
  evidence: RowEvidence | undefined;
  onRetry: () => void;
}) {
  const t = useTranslations('jobEvidence');
  const state = skillState(row.cells[column.competencyId]);
  if (!evidence || evidence.status === 'loading')
    return (
      <div className="flex flex-col gap-2">
        <output className="sr-only">{t('detail.loading')}</output>
        <Skeleton className="h-4" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  if (evidence.status === 'failed')
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3">
        <span className="text-body text-text-2">{t('detail.error')}</span>
        <Button size="compact" onClick={onRetry}>
          {t('retry')}
        </Button>
      </div>
    );
  const card = evidence.cards.find((c) => c.competencyId === column.competencyId);
  const backing = card?.items.filter((i) => i.highlighted) ?? [];
  // An item with no `own` reads as the lead does, so a claim-only competency's lines are claims (AGENTS.md 1.6).
  const isClaim = (i: { own: { provenance: string } | null }) => (i.own ?? card?.lead)?.provenance === 'claim';
  const claims = card?.items.filter((i) => !i.highlighted && isClaim(i)) ?? [];
  // Inspected work that does not reach the needed level is not a claim: it has its own label.
  const inspected = card?.items.filter((i) => !i.highlighted && !isClaim(i)) ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {card?.lead && (
        <span className="flex flex-wrap items-center gap-2">
          <Standing {...card.lead} />
        </span>
      )}
      {backing.length > 0 && <Lines title={t('detail.supported')} items={backing} />}
      {inspected.length > 0 && <Lines title={t('detail.inspected')} items={inspected} />}
      {claims.length > 0 && <Lines title={t('detail.claims')} items={claims} />}
      {state === 'none' && <p className="text-meta text-text-2">{t('detail.missing')}</p>}
      {state !== 'supported' && <p className="text-meta text-text">{t('detail.askNext', { name: column.name })}</p>}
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
