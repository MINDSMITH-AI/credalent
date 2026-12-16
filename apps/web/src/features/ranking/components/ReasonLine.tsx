'use client';
// The cited reason under a row's score (AIV-P1-165 §9), split out of RankingCells.tsx so the score cell can draw it
// (ranking redesign, AIV-P1-551): the wide column holds the sentence, the name column stays a name.

import { useTranslations } from '@credalent/i18n/react';
import type { Route } from 'next';
import Link from 'next/link';
import { evidenceAnchor, profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { saysNothingInspected, type Glance } from '../domain/glance.ts';
import type { CandidateScore } from '../domain/ranking.ts';

/**
 * Why the row ranks where it does, in one line citing the evidence item on the profile (AIV-P1-165 §9). A claim is
 * tagged a claim and said to count 0: it never reads as backing (AGENTS.md 1.6). Under a status that already says
 * nothing was inspected (AIV-P1-256) the claim's line is short: "Largest claim: …, claimed at N of 5. A claim counts 0."
 */
export function ReasonLine({
  reason,
  glance,
  personId,
  jobId,
}: {
  reason: NonNullable<CandidateScore['reason']>;
  glance: Glance | undefined;
  personId: string;
  jobId: string;
}) {
  const t = useTranslations();
  const short = reason.claim && saysNothingInspected(glance);
  return (
    <span className="mt-1 flex max-w-[64ch] flex-wrap items-center gap-x-1.5 gap-y-1 text-meta text-text-2">
      {/* Neutral words, as on the profile and in Compare: the amber pill read as a failed check (#677 §10, §11). */}
      {reason.claim && !short && <span className="font-bold text-text">{t('evidence.provenance.claim')}</span>}
      <span>
        {t(short ? 'ranking.reason.claimShort' : reason.claim ? 'ranking.reason.claim' : 'ranking.reason.backed')}{' '}
        {/* Built from opaque ids, which typed routes cannot check. */}
        <Link
          href={`${profileHref(personId, jobId)}#${evidenceAnchor(reason.itemId)}` as Route}
          className="text-text underline underline-offset-2"
        >
          {reason.competency}
        </Link>
        {t(reason.claim ? 'ranking.reason.claimLevel' : 'ranking.reason.backedLevel', {
          level: t('proficiency.level', { level: reason.level }),
        })}
      </span>
    </span>
  );
}
