'use client';
// Owner, 15 Dec 2026: My desk shows the pipeline as a chart, not only as lists. One horizontal bar per stage over every
// open job the member may see: CVs received, assessed, then each suggestion bucket. A bar is decorative (aria-hidden):
// its row's words and count carry the figure, and the card says the counts are observed (AGENTS.md 1.7). The buckets
// order attention and reject no one (1.5), so "Needs more evidence" is a bucket like the others, never a "rejected" bar.

import { useTranslations } from '@credalent/i18n/react';
import { Card, ValueBasis } from '@credalent/ui';
import { SUGGESTIONS } from '@/features/ranking/domain/simple.ts';
import type { JobCard } from '../domain/desk.ts';

export function PipelineChart({ jobs }: { jobs: JobCard[] }) {
  const t = useTranslations('desk.simple');
  const word = useTranslations('ranking.suggestion');
  const observed = useTranslations('ranking')('observed');
  const sum = (pick: (job: JobCard) => number) => jobs.reduce((total, job) => total + pick(job), 0);
  const rows = [
    { key: 'cvs', label: t('pipelineCvs'), count: sum((j) => j.cvs) },
    { key: 'assessed', label: t('pipelineAssessed'), count: sum((j) => j.assessed) },
    ...SUGGESTIONS.map((s) => ({ key: s, label: word(s), count: sum((j) => j.counts[s]) })),
  ];
  const max = rows[0]?.count ?? 0;
  if (max === 0) return null;
  return (
    <Card level={2} title={t('pipeline')} contentClassName="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.key} className="grid grid-cols-[7.5rem_minmax(0,1fr)_2rem] items-center gap-2 text-meta">
            <span className="text-text-2">{row.label}</span>
            <span aria-hidden="true" className="h-2.5 rounded-full bg-border">
              <span
                className="block h-full rounded-full bg-text-2"
                style={{ width: `${Math.max(row.count > 0 ? 3 : 0, Math.round((100 * row.count) / max))}%` }}
              />
            </span>
            <span className="text-end font-bold text-text">{row.count}</span>
          </li>
        ))}
      </ul>
      <ValueBasis basis="observed" label={observed} />
    </Card>
  );
}
