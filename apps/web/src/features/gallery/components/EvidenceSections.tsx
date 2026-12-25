'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  CompetencyRow,
  EvidenceHighlight,
  LevelMeter,
  NeedLevelBar,
  ClaimHatch,
  NeedVsProvenBar,
  ProvenanceTag,
  ScoreWithUncertainty,
  Kpi,
  StrengthMeter,
  ValueBasis,
  DataTable,
  type DataTableColumn,
  NotAvailable,
} from '@credalent/ui';
import type { ComponentProps } from 'react';
import { citations, evidenceText, sample, struckSpan } from '../domain/sample.ts';

const badge = 'me-1 inline-grid size-5 place-items-center rounded-full bg-action text-meta font-bold text-on-action';
const NUMBERED = {
  'src-1': <span className={badge}>{1}</span>,
  'src-2': <span className={badge}>{2}</span>,
};
import { Section, State } from './Section.tsx';

const s = sample.sections;

/** The score labels from packages/i18n, shared by the score section and the table's score column. */
export function useScoreLabels(compact = false) {
  const t = useTranslations('score');
  return {
    backedLabel: (backed: number) => t('backed', { backed }),
    captionLabel: (backed: number, upTo: number) => t(compact ? 'backedUpToCompact' : 'backedUpTo', { backed, upTo }),
    upToLabel: (upTo: number) => t('upToCompact', { upTo }),
    scaleLabel: (score: number) => t('ofHundred', { score }),
    unavailableLabel: t('unavailable'),
    compact,
  } satisfies Partial<ComponentProps<typeof ScoreWithUncertainty>>;
}

// shortcut: the "Score cannot be shown" state is not shown; the score components throw on bad values outside production by
// design, so the gallery (development only) cannot render it. Unit tests in packages/ui cover it.
type BasisRow = { job: string; assessed: number | null };
const basisRows: BasisRow[] = [
  { job: 'Senior AI Engineer', assessed: 11 },
  { job: 'Data Analyst', assessed: null },
];
const basisColumns: DataTableColumn<BasisRow>[] = [
  { id: 'job', header: 'Job', cell: (row) => row.job },
  {
    id: 'assessed',
    header: 'Assessed',
    basis: { kind: 'observed', label: sample.basis.observed },
    numeric: true,
    cell: (row) => (row.assessed === null ? <NotAvailable label={sample.basis.notAvailable} /> : row.assessed),
  },
];

export function EvidenceSections() {
  const t = useTranslations();
  const score = useScoreLabels();
  const compactScore = useScoreLabels(true);
  const need = (name: string, proven: number, claimed: number, needed: number, inspected = true, covered = false) => (
    <NeedVsProvenBar
      covered={covered}
      name={name}
      proven={proven}
      claimed={claimed}
      needed={needed}
      levelLabel={(v) => t('score.level', { ...v, needed: t('proficiency.level', { level: v.needed }) })}
      barLabel={(v) => t('score.levelBar', { ...v, needed: t('proficiency.level', { level: v.needed }) })}
      aboveLabel={t('score.aboveNeed')}
      meetsLabel={t('score.meetsNeed')}
      shortLabel={(short, claimedToo) => t(claimedToo ? 'score.shortClaimed' : 'score.short', { short })}
      partlyLabel={(short) => t('score.shortPartlyClaimed', { short })}
      notInspectedLabel={
        inspected ? undefined : (claimedToo) => t(claimedToo ? 'score.notInspectedClaimed' : 'score.notInspected')
      }
      unavailableLabel={t('score.unavailable')}
    />
  );
  const [cost, retrieval, arabic, production, automation, contract] = sample.needNames;
  return (
    <>
      <Section id="basis" title={s.basis}>
        <div className="flex flex-wrap gap-2">
          <ValueBasis basis="observed" label={sample.basis.observed} />
          <ValueBasis basis="baseline" label={sample.basis.baseline} />
          <ValueBasis basis="projection" label={sample.basis.projection} />
          <ValueBasis basis="not-available" label={sample.basis.notAvailable} />
          {/* The claim stripes an SVG chart fills with (ClaimHatch); decorative here. */}
          <svg aria-hidden="true" viewBox="0 0 48 12" className="h-3 w-12">
            <ClaimHatch id="gallery-claim-hatch" />
            <rect width="48" height="12" rx="6" fill="url(#gallery-claim-hatch)" />
          </svg>
        </div>
        {/* The basis once in the column header; unavailable cells are an em dash (AIV-P1-383). */}
        <DataTable
          caption={s.basis}
          columns={basisColumns}
          rows={basisRows}
          getRowId={(row) => row.job}
          emptyMessage=""
        />
      </Section>

      <Section id="stat" title={s.stat}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Kpi
            label={sample.stat.waiting}
            value="3"
            basis="observed"
            basisLabel={sample.basis.observed}
            notAvailableLabel={sample.basis.notAvailable}
            detail={sample.stat.oldest}
            action={<a href="#stat">{sample.stat.view}</a>}
          />
          <Kpi
            label={sample.stat.backed}
            value="54"
            unit="%"
            basis="observed"
            basisLabel={sample.basis.observed}
            notAvailableLabel={sample.basis.notAvailable}
            detail={sample.stat.across}
          />
          <Kpi
            label={sample.stat.ai}
            value={null}
            basis="observed"
            basisLabel={sample.basis.observed}
            notAvailableLabel={sample.basis.notAvailable}
          />
          <Kpi
            label={sample.stat.catalogue}
            value={null}
            basis="observed"
            basisLabel={sample.basis.observed}
            notAvailableLabel={sample.basis.notAvailable}
            error={sample.stat.error}
            action={<a href="#stat">{sample.stat.retry}</a>}
          />
        </div>
      </Section>

      <Section id="provenance" title={s.provenance}>
        <div className="flex flex-wrap gap-2">
          <ProvenanceTag provenance="corroborated" label={sample.provenance.corroborated} />
          <ProvenanceTag provenance="submitted" label={sample.provenance.submitted} />
          <ProvenanceTag provenance="interviewer" label={sample.provenance.interviewer} />
          <ProvenanceTag provenance="claim" label={sample.provenance.claim} />
          <ProvenanceTag provenance="contradictory" label={sample.provenance.contradictory} />
          <ProvenanceTag provenance="awaiting-defence" label={sample.provenance.awaitingDefence} />
        </div>
      </Section>

      <Section id="strength" title={s.strength}>
        <div className="flex flex-wrap gap-6">
          <StrengthMeter strength="strong" label={sample.strength.strong} />
          <StrengthMeter strength="medium" label={sample.strength.medium} />
          <StrengthMeter strength="supporting" label={sample.strength.supporting} />
          <StrengthMeter
            strength="claim"
            label={sample.strength.claim}
            countsAsZeroLabel={sample.strength.countsAsZero}
          />
          <StrengthMeter strength="none" label={sample.strength.none} />
        </div>
      </Section>

      <Section id="level" title={s.level}>
        <div className="flex flex-wrap gap-6">
          {sample.levels.map(([level, label]) => (
            <LevelMeter key={level} level={level} label={label} />
          ))}
          <LevelMeter {...sample.meetsNeed} />
        </div>
      </Section>

      <Section id="score" title={s.score}>
        <State title={sample.scoreStates.open}>
          <ScoreWithUncertainty backed={62} upTo={78} {...score} />
        </State>
        <State title={sample.scoreStates.closed}>
          <ScoreWithUncertainty backed={72} upTo={72} {...score} />
        </State>
        <State title={sample.scoreStates.compact}>
          <ScoreWithUncertainty backed={68} upTo={84} {...compactScore} />
        </State>
      </Section>

      <Section id="need" title={s.need}>
        <div className="divide-y divide-border">
          {need(cost ?? '', 1, 4, 2)}
          {need(retrieval ?? '', 2, 3, 3)}
          {need(arabic ?? '', 1, 1, 3)}
          {need(production ?? '', 4, 4, 3)}
          {/* "Against what the job needs" draws covered green (AIV-P1-530). */}
          {need(cost ?? '', 3, 4, 3, true, true)}
          {/* AIV-P1-257: nothing inspected for the competency, with and without a claim. */}
          {need(automation ?? '', 0, 4, 4, false)}
          {need(contract ?? '', 0, 0, 3, false)}
        </div>
        {/* AIV-P1-175: the bar alone, as a cell of the shortlist's "Side by side" table. */}
        <div className="flex flex-wrap gap-6">
          {(
            [
              [1, 3, 3],
              [2, 4, 3],
              [4, 4, 3],
            ] as const
          ).map(([proven, claimed, needed]) => (
            <NeedLevelBar
              key={`${proven}-${claimed}`}
              proven={proven}
              claimed={claimed}
              needed={needed}
              text={t('decisionPack.overview.cell', { proven, upTo: claimed })}
              label={t('score.levelBar', {
                proven,
                claimed,
                needed: t('proficiency.level', { level: needed }),
                levels: 5,
              })}
              unavailableLabel={t('score.unavailable')}
            />
          ))}
        </div>
      </Section>

      <Section id="evidence" title={s.evidence}>
        <p className="max-w-prose text-body text-text">
          <EvidenceHighlight
            text={evidenceText}
            citations={citations}
            markLabel={sample.markLabel}
            source={sample.evidenceSource}
          />
        </p>
        {/* AIV-P1-697: each cited span led by a number, and a span struck through (as "Your description" on Add a job). */}
        <p className="max-w-prose text-body text-text">
          <EvidenceHighlight
            text={evidenceText}
            citations={citations}
            markLabel={sample.markLabel}
            source={sample.evidenceSource}
            leads={NUMBERED}
            struck={[struckSpan]}
            selected="src-1"
          />
        </p>
      </Section>

      <Section id="competency" title={s.competency}>
        {(
          [
            [sample.competency.retrieval, t('competency.weightMandatory', { weight: '20%' }), 3, 3, 3],
            [sample.competency.arabic, t('competency.weight', { weight: '10%' }), 0, 4, 3],
            [cost ?? '', t('competency.weight', { weight: '10%' }), 1, 2, 3],
            [contract ?? '', t('competency.weight', { weight: '5%' }), 0, 0, 3],
          ] as const
        ).map(([name, weightLabel, proven, claimed, needed]) => (
          <CompetencyRow
            key={name}
            name={name}
            weightLabel={weightLabel}
            proven={proven}
            claimed={claimed}
            needed={needed}
            barLabel={t('score.levelBar', {
              proven,
              claimed,
              needed: t('proficiency.level', { level: needed }),
              levels: 5,
            })}
            meetsLabel={t('score.meetsNeed')}
            claimOnlyLabel={t('score.claimOnly')}
            notInspectedLabel={t('score.notInspected')}
            belowLabel={t('score.short')}
            sourcesLabel={t('competency.sources', { count: 2 })}
            sourcesHref="#evidence"
            unavailableLabel={t('score.unavailable')}
          />
        ))}
      </Section>
    </>
  );
}
