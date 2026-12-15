'use client';
// Owner, 15 Dec 2026: My desk's chart of how well each open job's scores are backed. One shared Mix per job (backed solid,
// a claim hatched and counted zero, unknown empty: AGENTS.md 1.6), its title linking to the job's candidates. A job with no
// competency scored yet is left out rather than drawn as an empty bar; with none scored the card is not drawn at all.

import { useTranslations } from '@credalent/i18n/react';
import { Card, Mix, ScoreKey, ValueBasis } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import type { JobCard } from '../domain/desk.ts';

export function EvidenceByJob({ jobs }: { jobs: JobCard[] }) {
  const t = useTranslations('desk.simple');
  const kpi = useTranslations('desk.kpi');
  const observed = useTranslations('ranking')('observed');
  const scored = jobs.filter((j) => j.coverage.backed + j.coverage.claim + j.coverage.unknown > 0);
  if (scored.length === 0) return null;
  return (
    <Card level={2} title={t('evidenceByJob')} contentClassName="flex flex-col gap-3">
      <ul className="flex flex-col gap-2.5">
        {scored.map((job) => (
          <li key={job.jobId} className="flex flex-col gap-1">
            <Link
              href={jobPageHref(job.jobId, 'candidates') as Route}
              className="truncate text-meta font-bold text-text hover:underline"
            >
              {job.title}
            </Link>
            <Mix {...job.coverage} label={kpi('mix', job.coverage)} unavailableLabel={kpi('keyUnknown')} />
          </li>
        ))}
      </ul>
      <ScoreKey labels={{ backed: kpi('keyBacked'), claim: kpi('keyClaim'), unknown: kpi('keyUnknown') }} />
      <ValueBasis basis="observed" label={observed} />
    </Card>
  );
}
