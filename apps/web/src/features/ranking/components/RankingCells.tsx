'use client';
// The review table's cells (AIV-P1-034, split out of RankingTable.tsx in the ranking redesign, 15 Dec 2026). Deviations
// are listed on RankingTable.tsx; the ones that are a cell's own:
// - the candidate cell leads with the shared Avatar (first and last initials, decorative; the name says who),
//   inside the name link so a phone card's cover link stays the name; an unread CV shows "?";
// - "Best at" moved from under the name into the row's details; the cited words (AIV-P1-518) or reason line sits under the score, in the wide
//   column, so the name column holds a name and a stage and never wraps (AIV-P1-551, ReasonLine.tsx);
// - the details toggle sits under the name: see CandidateDetails.tsx;
// - "Main evidence gap" is the heaviest competency proven below the job's need (`gap`), "None" when none is, and
//   "No evidence yet" for someone assessed with nothing to score: a gap to close, never a verdict (AGENTS.md 1.6).

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { ArchiveIcon, Avatar, Button, Chip, IconChip, LevelMeter, ReviewBadge } from '@credalent/ui';
import { ChevronRight } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { RequestStatusChip } from '@/features/evidence-requests';
import { RemovedLine } from '@/features/remove-from-job';
import type { DuplicatesView } from '../domain/duplicates.ts';
import { rowName, type Apart, type CandidateRow, type CandidateScore } from '../domain/ranking.ts';
import { gap, suggestion, verifiedPercent } from '../domain/simple.ts';
import { DuplicateActions } from './DuplicateActions.tsx';
import { NotYet } from './ScoreCell.tsx';

/** The shared Avatar, decorative: the name beside it says who (an unread CV, named by its file, shows the icon). */
export function CandidateAvatar({ row }: { row: Pick<CandidateRow, 'name' | 'fileName'> }) {
  return <Avatar name={row.fileName ? '' : (row.name ?? '')} />;
}

export function NameCell({
  row,
  jobId,
  duplicates,
  compact,
}: {
  row: CandidateRow;
  jobId?: string;
  duplicates?: DuplicatesView | undefined;
  /** In the table: a duplicate is a chip beside the name, its actions are in the row's details (AIV-P1-692). */
  compact?: boolean;
}) {
  const t = useTranslations('ranking');
  // An unread CV's file name is not a person's name (AIV-P1-172): it is the secondary line, on the page only.
  const name = rowName(row, t('unnamed'), t('nameNotRead'));
  const link = (children: ReactNode, className: string, title?: string) =>
    jobId ? (
      // profileHref builds the path from opaque ids, which typed routes cannot check.
      <Link
        href={profileHref(row.personId, jobId) as Route}
        title={title}
        className={`font-bold whitespace-nowrap text-text underline-offset-2 hover:underline ${className}`}
      >
        {children}
      </Link>
    ) : (
      <span className="font-bold">{children}</span>
    );
  // AIV-P2-140: an archived person keeps their rank and score; the icon and the word say so.
  const archived = row.archived && <IconChip icon={<ArchiveIcon />} label={t('archived')} />;
  // AIV-P2-163: the one request status chip, as Job Evidence, the profile and the Inbox show it.
  const request = row.request && <RequestStatusChip state={row.request} />;
  if (compact) {
    const flagged = duplicates ? row.duplicates : undefined;
    const second = Boolean(
      row.fileName ||
      row.apart ||
      row.removal ||
      row.archived ||
      row.request ||
      flagged?.mergedCount ||
      flagged?.possible.length,
    );
    return (
      // AIV-P1-787: every closed row is one height and no wider for its tags: the avatar, the name and one line under it.
      // `w-0 flex-1`: the text asks for no width of its own, so in a narrow window it is the name that is cut, with its whole
      // text in `title`, and never the columns after it (AIV-P1-801).
      <span className="flex h-14 max-w-72 min-w-40 items-center gap-3">
        <CandidateAvatar row={row} />
        <span className="flex w-0 min-w-0 flex-1 flex-col items-start">
          {/* A long name or address is cut with its whole text in `title`, never run into the next column. */}
          {link(
            <span className="truncate">{name}</span>,
            `flex max-w-full items-center ${second ? 'min-h-6' : 'min-h-11'}`,
            name,
          )}
          {second && (
            <span className="flex max-w-full items-center gap-2 overflow-hidden text-meta whitespace-nowrap text-text-2 *:shrink-0">
              {/* First, so it is what stays in view beside the tags. */}
              {row.apart && <ApartLine apart={row.apart} compact />}
              {archived}
              {request}
              {!!flagged?.mergedCount && <Chip>{t('duplicates.chip', { count: flagged.mergedCount })}</Chip>}
              {!!flagged?.possible.length && <Chip tone="warn">{t('duplicates.flag')}</Chip>}
              {row.fileName && <span>{row.fileName}</span>}
              {row.removal && (
                <span title={row.removal.note || undefined}>
                  <RemovedLine removal={row.removal} />
                </span>
              )}
            </span>
          )}
        </span>
      </span>
    );
  }
  return (
    <>
      <span className="contents">
        {link(
          <>
            <CandidateAvatar row={row} />
            {name}
          </>,
          'inline-flex items-center gap-3',
        )}
        {archived && <span className="ms-2">{archived}</span>}
        {request && <span className="ms-2">{request}</span>}
      </span>
      {row.fileName && <span className="block text-meta text-text-2">{row.fileName}</span>}
      {row.apart && <ApartLine apart={row.apart} />}
      {row.removal && <RemovedLine removal={row.removal} />}
      {row.duplicates && duplicates && (
        <DuplicateActions rowId={row.id} duplicates={row.duplicates} view={duplicates} />
      )}
    </>
  );
}

/** Under a name someone else on the list has too: their address, or when they were added (AIV-P1-782). */
export function ApartLine({ apart, compact }: { apart: Apart; compact?: boolean }) {
  const t = useTranslations('ranking');
  const zone = zoneLabel(useTimeZone());
  const text = 'email' in apart ? apart.email : t('addedAt', { at: apart.addedAt, zone });
  return (
    <span
      title={compact ? text : undefined}
      className={`block text-meta font-normal text-text-2 ${compact ? 'max-w-full truncate' : ''}`}
    >
      {text}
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

/** The arrow that opens the row's details, then the rank; a claims-only or removed row has no number (AIV-P1-692). */
export function RankCell({ row, open, onToggle }: { row: CandidateRow; open: boolean; onToggle?: () => void }) {
  const t = useTranslations('ranking');
  const { score } = row;
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-text-2 tabular-nums">
      {onToggle && (
        <Button
          variant="ghost"
          size="iconOnly"
          aria-expanded={open}
          aria-label={t('details.toggle', { name: rowName(row, t('unnamed'), t('nameNotRead')) })}
          onClick={onToggle}
        >
          <ChevronRight
            aria-hidden="true"
            className={`size-4.5 transition-transform duration-motion ease-case motion-reduce:transition-none ${open ? 'rotate-90' : 'rtl:rotate-180'}`}
          />
        </Button>
      )}
      {score && !score.band && !row.removal && <RankWords score={score} />}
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
    // min-w-24: its heading keeps to two lines in a narrow window.
    <span className="block min-w-24">
      <LevelMeter
        level={score.meetsNeed}
        of={score.competencyCount}
        label={t('meetsNeed', { meets: score.meetsNeed, count: score.competencyCount })}
      />
    </span>
  );
}

/** The main evidence gap: a gap to close by asking, never a reason to reject (AGENTS.md 1.6). */
export function GapCell({ row }: { row: CandidateRow }) {
  const t = useTranslations('ranking');
  if (!row.score) return row.noEvidence ? <span className="text-text-2">{t('gapNoEvidence')}</span> : null;
  const name = gap(row.score.skills);
  return name ? (
    // One line (AIV-P1-692); the row's details list every competency in full.
    <span className="line-clamp-2 min-w-24 max-w-32" title={name}>
      {name}
    </span>
  ) : (
    <span className="text-meta text-text-2">{t('noneMissing')}</span>
  );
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
      <ul className="mt-1 flex flex-col gap-1">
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
