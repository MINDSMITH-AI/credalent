'use client';
// The review table's cells (AIV-P1-034, split out of RankingTable.tsx in the ranking redesign, 15 Dec 2026). Deviations
// are listed on RankingTable.tsx; the ones that are a cell's own:
// - the candidate cell leads with the shared avatar Tile (first and last initials, decorative; the name says who),
//   inside the name link so a phone card's cover link stays the name; an unread CV shows "?";
// - "Best at" moved from under the name into the row's details, so the row keeps one cited reason line;
// - the details toggle sits under the name (DataTable draws no full-width expansion row): see CandidateDetails.tsx;
// - "Main evidence gap" is the heaviest competency proven below the job's need (`gap`), "None" when none is, and
//   "No evidence yet" for someone assessed with nothing to score: a gap to close, never a verdict (AGENTS.md 1.6).

import type { Stage } from '@credalent/intake';
import { useTranslations } from '@credalent/i18n/react';
import { ArchiveIcon, IconChip, LevelMeter, ReviewBadge, Tile } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { evidenceAnchor, profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { RemovedLine } from '@/features/remove-from-job';
import type { DuplicatesView } from '../domain/duplicates.ts';
import { saysNothingInspected, type Glance } from '../domain/glance.ts';
import { rankedRowId, rowName, type CandidateRow, type CandidateScore } from '../domain/ranking.ts';
import { gap, suggestion, verifiedPercent } from '../domain/simple.ts';
import { chartInitials } from '../domain/stageChart.ts';
import { CandidateDetails, type DetailsView } from './CandidateDetails.tsx';
import { DuplicateActions } from './DuplicateActions.tsx';
import { NotYet } from './ScoreCell.tsx';
import { StageLine } from './StageLine.tsx';

export function StageText({ stage }: { stage: Stage }) {
  const t = useTranslations('ranking');
  return t(`stages.${stage}`);
}

/** The person's initials in the shared Tile, decorative: the name beside it says who (an unread CV reads "?"). */
export function Initials({ row }: { row: Pick<CandidateRow, 'name' | 'fileName'> }) {
  const t = useTranslations('ranking');
  return (
    <Tile className="rounded-full">
      {!row.fileName && row.name ? chartInitials(row.name) : t('stageChart.initialsUnknown')}
    </Tile>
  );
}

export function NameCell({
  row,
  jobId,
  duplicates,
  details,
}: {
  row: CandidateRow;
  jobId?: string;
  duplicates?: DuplicatesView | undefined;
  /** The row's expandable details (competencies, best at, open profile, invite); absent in the not-assessed list. */
  details?: DetailsView | undefined;
}) {
  const t = useTranslations('ranking');
  // An unread CV's file name is not a person's name (AIV-P1-172): it is the secondary line, on the page only.
  const name = rowName(row, t('unnamed'), t('nameNotRead'));
  const open = details?.openId === row.personId;
  return (
    <>
      {jobId ? (
        // profileHref builds the path from opaque ids, which typed routes cannot check.
        <Link
          href={profileHref(row.personId, jobId) as Route}
          className="inline-flex items-center gap-3 font-bold text-text underline-offset-2 hover:underline"
        >
          <Initials row={row} />
          {name}
        </Link>
      ) : (
        <span className="font-bold">{name}</span>
      )}
      {/* AIV-P2-140: an archived person keeps their rank and score; the icon and the word say so. */}
      {row.archived && <IconChip icon={<ArchiveIcon />} label={t('archived')} className="ms-2" />}
      {row.fileName && <span className="block text-meta text-text-2">{row.fileName}</span>}
      <span className="block text-meta text-text-2">
        <StageLine row={row} />
      </span>
      {row.removal && <RemovedLine removal={row.removal} />}
      {jobId && row.score?.reason && (
        <ReasonLine reason={row.score.reason} glance={row.score.glance} personId={row.personId} jobId={jobId} />
      )}
      {row.duplicates && duplicates && (
        <DuplicateActions rowId={row.id} duplicates={row.duplicates} view={duplicates} />
      )}
      {jobId && details && row.score && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={rankedRowId(row.personId)}
            // One name whatever the state: aria-expanded says whether it is open (the chevron turns).
            aria-label={t('details.for', { name })}
            onClick={() => details.onOpenChange(open ? null : row.personId)}
            className="mt-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-meta font-bold text-action-text underline-offset-2 hover:underline"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              className={`size-3.5 transition-transform duration-motion motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
            >
              <path d="m4 6 4 4 4-4" />
            </svg>
            {t('details.show')}
          </button>
          {open && <CandidateDetails row={row} jobId={jobId} name={name} onInvite={details.onInvite} />}
        </>
      )}
    </>
  );
}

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
        {t(reason.claim ? 'ranking.reason.claimLevel' : 'ranking.reason.backedLevel', { level: reason.level })}
      </span>
    </span>
  );
}

/**
 * A shared claims-only band reads "Tied #4–6" and a claims-only row alone in its band "Claims only": never a rank that
 * reads as a lead on claims (AIV-P1-277, AGENTS.md 1.6). Only backed candidates show a bare rank.
 */
export function RankWords({ score }: { score: Pick<CandidateScore, 'rank' | 'tiedTo' | 'band'> }) {
  const t = useTranslations('ranking');
  return score.tiedTo ? t('tied', { from: score.rank, to: score.tiedTo }) : score.band ? t('claimsOnly') : score.rank;
}

export function RankCell({ score }: { score: CandidateScore }) {
  return (
    <span className="whitespace-nowrap text-text-2 tabular-nums">
      <RankWords score={score} />
    </span>
  );
}

export function VerifiedCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  const percent = verifiedPercent(score);
  return percent === null ? (
    <NotYet />
  ) : (
    <span className="whitespace-nowrap tabular-nums">{t('simple.verifiedCell', { percent })}</span>
  );
}

/** A result citing no evidence (AIV-P1-325): its suggestion is to request evidence. */
export function NeedsEvidenceBadge() {
  const t = useTranslations('ranking');
  return <ReviewBadge review="moreEvidence" label={t('suggestion.moreEvidence')} />;
}

/** A suggestion orders attention: "Interview" reads supported, every other one informational, never a warning (1.5). */
export function SuggestionBadge({ score }: { score: Pick<CandidateScore, 'backedScore' | 'verifiedScore'> }) {
  const t = useTranslations('ranking');
  const bucket = suggestion(score);
  return <ReviewBadge review={bucket} label={t(`suggestion.${bucket}`)} />;
}

/** Evidence coverage: how many of the scoring guide's competencies the evidence proves at the needed level. */
export function MeetsNeedCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  return (
    <LevelMeter
      level={score.meetsNeed}
      of={score.competencyCount}
      label={t('meetsNeed', { meets: score.meetsNeed, count: score.competencyCount })}
    />
  );
}

/** The main evidence gap: a gap to close by asking, never a reason to reject (AGENTS.md 1.6). */
export function GapCell({ row }: { row: CandidateRow }) {
  const t = useTranslations('ranking');
  if (!row.score) return row.noEvidence ? <span className="text-text-2">{t('gapNoEvidence')}</span> : null;
  const name = gap(row.score.skills);
  return name ? <span>{name}</span> : <span className="text-meta text-text-2">{t('noneMissing')}</span>;
}

export function ConfidenceCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  return t(`confidence.${score.confidence}`);
}

export function MissingCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  if (score.missing.length === 0) return <span className="text-meta text-text-2">{t('noneMissing')}</span>;
  // A native disclosure: the count opens to the competencies, by mouse or keyboard (AIV-P1-165 §9).
  return (
    <details className="min-w-36 text-meta text-text-2">
      <summary className="cursor-pointer rounded-xs text-text underline underline-offset-2">
        {t('missingCount', { count: score.missing.length })}
      </summary>
      <ul className="mt-1 flex flex-col gap-0.5">
        {score.missing.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </details>
  );
}

export function ScoredCell({ score }: { score: CandidateScore }) {
  const t = useTranslations('ranking');
  return <span className="whitespace-nowrap tabular-nums">{t('scoredOn', { value: score.assessedAt })}</span>;
}
