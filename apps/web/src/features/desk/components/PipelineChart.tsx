'use client';
// Owner, 15 Dec 2026: My desk shows the pipeline as a chart, not only as lists. One horizontal bar per stage over every
// open job the member may see: CVs received, then where those people stand now (AIV-P1-786: stages, never the
// suggestion buckets, so a hired person shows as hired). A bar is decorative (aria-hidden): its row's words and count
// carry the figure, and the card says the counts are observed (AGENTS.md 1.7). "Not advanced" is a person's recorded
// decision, never an automatic one (1.5).

import { useTranslations } from '@credalent/i18n/react';
import { Card, Hbar, ValueBasis } from '@credalent/ui';
import { PIPELINE_STAGES, type JobCard, type PipelineStage } from '../domain/desk.ts';

/** Shown even at 0; the others only once someone is there. */
const ALWAYS: readonly PipelineStage[] = ['toAssess', 'assessing', 'interview', 'round2', 'hired'];

export function PipelineChart({ jobs }: { jobs: JobCard[] }) {
  const t = useTranslations('desk.simple');
  const observed = useTranslations('ranking')('observed');
  const notYet = useTranslations('insights.basis')('not_yet_available');
  const sum = (pick: (job: JobCard) => number) => jobs.reduce((total, job) => total + pick(job), 0);
  const rows = [
    { key: 'cvs', label: t('pipelineCvs'), count: sum((j) => j.cvs) },
    ...PIPELINE_STAGES.map((s) => ({ key: s, label: t(`stage.${s}`), count: sum((j) => j.stages[s]) })).filter(
      (row) => row.count > 0 || ALWAYS.includes(row.key),
    ),
  ];
  const max = Math.max(...rows.map((row) => row.count));
  if (max === 0) return null;
  return (
    <Card level={2} title={t('pipeline')} contentClassName="flex flex-col gap-3">
      <Hbar
        max={max}
        unavailableLabel={notYet}
        rows={rows.map((row) => ({ label: row.label, value: row.count, text: String(row.count) }))}
      />
      <ValueBasis basis="observed" label={observed} />
    </Card>
  );
}
