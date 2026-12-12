'use client';
// AIV-P1-506: My desk's three cards under the assistant strip, from the Credalent Blue artboard R-Desk 2.1
// (docs/01-design/artboards/R-Desk.dc.html). Deviations, each with its reason:
// - "Ready for you" is the shared Kpi (a count and its basis), not the artboard's Ring: the Ring is a backed score, and a
//   count of tasks must not read as one; its link goes to "Needs you" below, not "Start with <name>" (no name is read);
// - "Evidence coverage" is titled "Evidence behind scores": the copy test bans the artboard's phrase in the recruiter
//   app (AIV-P1-165). It counts a competency as backed only when something was proven; a claim counts zero and is the
//   hatched part of the Mix (AGENTS.md 1.6); its chip counts the assessed applications on open jobs;
// - "Interviews per hire" shows "Before" (baseline), "Now" (observed) and "Target" (the pilot pass line) only when a hire
//   has completed; before that, and when its read failed, the Kpi says "Not yet available" or why, never a figure;
//   the artboard's "Target" outline bar is drawn as a plain bar here (Vbar has one quiet tone);
// - an admin or recruiter sees all three; anyone else sees "Ready for you" and "Evidence behind scores" only.

import { useTranslations } from '@credalent/i18n/react';
import { Card, Chip, Kpi, Link as TextLink, Mix, Stat, ValueBasis, Vbar } from '@credalent/ui';
import type { Coverage, HireCard } from '../domain/desk.ts';

type Props = {
  needsYou: number;
  /** Calendar days the oldest waiting item has waited; null with none. */
  oldest: number | null;
  /** Null for a role with no jobs (an interviewer). */
  coverage: (Coverage & { assessed: number }) | null;
  hires: HireCard | null;
};

export function DeskKpis({ needsYou, oldest, coverage, hires }: Props) {
  const t = useTranslations('desk.kpi');
  const basis = useTranslations('insights.basis');
  const observed = basis('observed');
  const notYet = basis('not_yet_available');
  const total = coverage ? coverage.backed + coverage.claim + coverage.unknown : 0;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-4">
      <Kpi
        label={t('ready')}
        value={String(needsYou)}
        basis="observed"
        basisLabel={observed}
        notAvailableLabel={notYet}
        detail={oldest === null ? t('nothing') : t('oldest', { days: oldest })}
        action={needsYou > 0 && <TextLink href="#needs-you">{t('seeTasks')}</TextLink>}
      />
      {coverage &&
        (total === 0 ? (
          <Kpi
            label={t('coverage')}
            value={null}
            basis="observed"
            basisLabel={observed}
            notAvailableLabel={notYet}
            detail={t('coverageNone')}
          />
        ) : (
          <Card
            contentClassName="flex flex-col gap-3"
            title={
              <span className="flex items-center justify-between gap-3">
                {t('coverage')}
                <Chip>{t('assessed', { count: coverage.assessed })}</Chip>
              </span>
            }
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <Stat value={`${Math.round((coverage.backed / total) * 100)}%`} caption={t('backedShare')} />
              <ValueBasis basis="observed" label={observed} />
            </div>
            <Mix
              backed={coverage.backed}
              claim={coverage.claim}
              unknown={coverage.unknown}
              label={t('mix', coverage)}
              keyLabels={{ backed: t('keyBacked'), claim: t('keyClaim'), unknown: t('keyUnknown') }}
              unavailableLabel={notYet}
            />
          </Card>
        ))}
      {hires &&
        (hires.status === 'error' ? (
          <Kpi
            label={t('hires')}
            value={null}
            basis="observed"
            basisLabel={observed}
            notAvailableLabel={notYet}
            error={t('hiresError')}
          />
        ) : hires.now === null ? (
          <Kpi
            label={t('hires')}
            value={null}
            basis="observed"
            basisLabel={observed}
            notAvailableLabel={notYet}
            detail={t('hiresNone')}
          />
        ) : (
          <Card title={t('hires')} contentClassName="flex flex-col gap-3">
            <Vbar
              max={Math.max(hires.before ?? 0, hires.now, hires.target ?? 0)}
              unavailableLabel={notYet}
              bars={[
                ...(hires.before === null
                  ? []
                  : [{ label: t('before'), value: hires.before, text: String(hires.before) }]),
                { label: t('now'), value: hires.now, text: String(hires.now), tone: 'on' as const },
                ...(hires.target === null
                  ? []
                  : [{ label: t('target'), value: hires.target, text: String(hires.target) }]),
              ]}
            />
            <p className="text-label font-semibold text-text">
              {hires.before === null || hires.before === hires.now
                ? t('hiresNow', { now: hires.now })
                : t(hires.now < hires.before ? 'fewer' : 'more', { n: Math.abs(hires.before - hires.now) })}
            </p>
            <ValueBasis basis="observed" label={observed} />
          </Card>
        ))}
    </div>
  );
}
