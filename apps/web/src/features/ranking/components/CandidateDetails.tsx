'use client';
// A review table row's details (ranking redesign, 15 Dec 2026), what R-Ranking 5.1's ranked list opened
// (docs/01-design/artboards/R-Ranking.dc.html). Deviations:
// - AIV-P1-580: the table uses a full-width detail row and narrow cards keep the panel below the summary;
// - each competency is the shared NeedLevelBar on its 0–5 levels (proven solid, claimed hatched, the need ticked), not
//   a 0–100 bar: Credalent scores competencies in levels;
// - the cited reason stays on the row itself (every score keeps its citation in view, AGENTS.md 1.6); the details add
//   "Best at" (a skill proven at the need, never a claim), "Open profile" and, for members the server allows, "Invite to
//   interview" unless it is already the row's next step (one control per action), which only opens the
//   shared choose preview: nothing changes until a person confirms (1.5).

import { useTranslations } from '@credalent/i18n/react';
import { Button, NeedLevelBar, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { nextAction } from '../domain/nextAction.ts';
import { rankedRowId, type CandidateRow } from '../domain/ranking.ts';
import { bestAt } from '../domain/simple.ts';

/** Which row's details are open (one at a time) and what they may offer. */
export type DetailsView = {
  openId: string | null;
  onOpenChange: (personId: string | null) => void;
  /** Opens the choose-for-interview preview for one row; absent when this member may not choose. */
  onInvite?: ((row: CandidateRow) => void) | undefined;
};

export function CandidateDetails({
  row,
  jobId,
  name,
  onInvite,
}: {
  row: CandidateRow;
  jobId: string;
  name: string;
  onInvite?: ((row: CandidateRow) => void) | undefined;
}) {
  const t = useTranslations();
  const { score } = row;
  if (!score) return null;
  const best = bestAt(score.skills);
  return (
    <div id={rankedRowId(row.personId)} className="relative flex flex-col gap-4 text-start">
      {best && <p className="text-body font-bold text-text">{t('ranking.simple.bestAt', { skill: best })}</p>}
      {score.skills.length > 0 && (
        <ul
          aria-label={t('ranking.details.skills')}
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-x-8 gap-y-4"
        >
          {score.skills.map((s) => (
            <li key={s.name} className="flex min-w-0 flex-col justify-between gap-1 wrap-anywhere">
              <span className="text-meta text-text">{s.name}</span>
              <NeedLevelBar
                proven={s.proven}
                claimed={s.claimed}
                needed={s.levelNeeded}
                text={t('ranking.simple.panel.barText', { proven: s.proven, needed: s.levelNeeded })}
                label={
                  s.claimed > s.proven
                    ? t('ranking.simple.panel.barClaimed', {
                        name: s.name,
                        proven: s.proven,
                        claimed: s.claimed,
                        needed: t('proficiency.level', { level: s.levelNeeded }),
                      })
                    : t('ranking.simple.panel.bar', {
                        name: s.name,
                        proven: s.proven,
                        needed: t('proficiency.level', { level: s.levelNeeded }),
                      })
                }
                unavailableLabel={t('score.unavailable')}
              />
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
        <Link
          href={profileHref(row.personId, jobId) as Route}
          aria-label={t('ranking.board.openProfileFor', { name })}
          className={buttonClassName('secondary')}
        >
          {t('ranking.board.openProfile')}
        </Link>
        {/* Only where the row's own next step is not already "Invite to interview": one control per action. */}
        {onInvite && !row.removal && nextAction(row)?.kind !== 'invite' && (
          <Button
            variant="secondary"
            aria-label={t('ranking.simple.inviteFor', { name })}
            onClick={() => onInvite(row)}
          >
            {t('ranking.simple.invite')}
          </Button>
        )}
      </div>
    </div>
  );
}
