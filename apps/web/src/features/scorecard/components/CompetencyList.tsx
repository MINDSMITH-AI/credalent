'use client';

import { useTranslations } from '@credalent/i18n/react';
import { notAssessed, type ScorecardDraft } from '@credalent/interviews';
import { Chip, Select } from '@credalent/ui';
import type { ScorecardCompetency } from '../domain/scorecard.ts';

/** One competency's row: how far it is (rated, not tested or not yet), its evidence gap and its questions left. */
export function progressOf(competency: ScorecardCompetency, draft: ScorecardDraft) {
  const d = draft.competencies.find((c) => c.competencyId === competency.competencyId);
  const written = d ? d.questions.filter((q) => q.text) : [];
  const total = written.length;
  const left = written.filter((q) => q.mark === null).length;
  const state = !d ? 'open' : notAssessed(d) ? 'untested' : d.rating ? 'rated' : 'open';
  const gap = competency.evidence?.claimOnly
    ? 'claimToTest'
    : !competency.evidence || competency.evidence.items.length === 0
      ? 'unassessed'
      : null;
  return { state, total, left, gap } as const;
}

/**
 * The competency list (AIV-P1-714): a button per competency on a wide screen, a dropdown on a narrow one. Each shows its
 * weight, completion, evidence gap and questions left; the current one is marked with `aria-current`.
 */
export function CompetencyList({
  competencies,
  draft,
  currentId,
  narrow,
  onSelect,
}: {
  competencies: readonly ScorecardCompetency[];
  draft: ScorecardDraft;
  currentId: string;
  narrow: boolean;
  onSelect: (competencyId: string) => void;
}) {
  const t = useTranslations();
  const label = (c: ScorecardCompetency) => {
    const p = progressOf(c, draft);
    return `${c.name} · ${t('candidateProfile.weight', { weight: c.weightPercent })} · ${t(`scorecard.list.${p.state}`)}`;
  };
  if (narrow)
    return (
      <div className="flex flex-col gap-2">
        <label htmlFor="competency-picker" className="text-label font-bold text-text">
          {t('scorecard.list.title')}
        </label>
        <Select id="competency-picker" value={currentId} onChange={(event) => onSelect(event.target.value)}>
          {competencies.map((c) => (
            <option key={c.competencyId} value={c.competencyId}>
              {label(c)}
            </option>
          ))}
        </Select>
      </div>
    );
  const row = (c: ScorecardCompetency) => {
    const p = progressOf(c, draft);
    const current = c.competencyId === currentId;
    return (
      <li key={c.competencyId}>
        <button
          type="button"
          aria-current={current ? 'true' : undefined}
          onClick={() => onSelect(c.competencyId)}
          className={`flex min-h-11 w-full flex-col gap-1 rounded-control border border-s-4 p-3 text-start ${current ? 'border-action bg-action-subtle' : 'border-border bg-surface'}`}
        >
          <span className="font-bold text-text">
            {c.name}{' '}
            <span className="font-sans text-meta font-normal text-text-2 tabular-nums">
              {t('candidateProfile.weight', { weight: c.weightPercent })}
            </span>
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-text-2">
            <span>{t(`scorecard.list.${p.state}`)}</span>
            {p.gap && <Chip>{t(`scorecard.${p.gap}`)}</Chip>}
            {/* No question is not "covered". Questions about their code take no mark, so nothing is said of them. */}
            {p.total > 0 ? (
              <span>{t('scorecard.list.left', { count: p.left })}</span>
            ) : (
              !c.codeQuestions?.length && <span>{t('scorecard.list.noQuestion')}</span>
            )}
          </span>
        </button>
      </li>
    );
  };
  const own = competencies.filter((c) => !c.other);
  const others = competencies.filter((c) => c.other);
  return (
    <nav aria-label={t('scorecard.list.title')} className="flex flex-col gap-2">
      <h2 className="font-display text-section text-text">{t('scorecard.list.title')}</h2>
      <ul className="flex flex-col gap-2">{own.map(row)}</ul>
      {others.length > 0 && (
        <>
          <h3 className="mt-2 text-label font-bold text-text-2">{t('scorecard.others')}</h3>
          <ul className="flex flex-col gap-2">{others.map(row)}</ul>
        </>
      )}
    </nav>
  );
}
