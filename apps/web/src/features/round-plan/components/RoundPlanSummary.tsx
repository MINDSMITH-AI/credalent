'use client';

// AIV-P1-292: a job's interview rounds as one line under its interviews ("3 rounds: Technical, System design, Hiring
// owner"), with "Edit rounds" opening the editor in place. No artboard draws a job's Interviews tab; the line follows
// the editor's card, and "Edit rounds" is a secondary button, as the tab's one primary action is "Go to ranking".
import type { PlanRound } from '@credalent/interviews';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card } from '@credalent/ui';
import { useId, type ReactNode, type RefObject } from 'react';

type Props = {
  rounds: readonly PlanRound[];
  canEdit: boolean;
  expanded: boolean;
  onToggle: () => void;
  regionRef: RefObject<HTMLDivElement | null>;
  /** The round plan editor, shown when expanded. */
  children: ReactNode;
};

export function RoundPlanSummary({ rounds, canEdit, expanded, onToggle, regionRef, children }: Props) {
  const t = useTranslations('roundPlan');
  const regionId = useId();
  const names = rounds.map((round, i) => round.name ?? t('roundNumber', { n: i + 1 })).join(', ');
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-body text-text">
            {rounds.length === 0 ? t('none') : t('summary', { count: rounds.length, names })}
          </p>
          <Button aria-expanded={expanded} aria-controls={regionId} onClick={onToggle}>
            {t(canEdit ? 'edit' : 'show')}
          </Button>
        </div>
      </Card>
      {/* Hidden, not unmounted: edits not yet saved survive folding it away. */}
      <div id={regionId} ref={regionRef} hidden={!expanded}>
        {children}
      </div>
    </div>
  );
}
