'use client';
// AIV-P1-506: My desk's three cards under the assistant strip, from the Credalent Blue artboard R-Desk 2.1
// (docs/01-design/artboards/R-Desk.dc.html). Deviations, each with its reason:
// - "Ready for you" is a count and its basis in a Card with a 20 px heading, like every card of the row (AIV-P1-694; the
//   shared Kpi's label is not a heading), not the artboard's Ring: the Ring is a backed score, and a
//   count of tasks must not read as one; its link goes to "Needs you" below, not "Start with <name>" (no name is read);
// - "Evidence coverage" is titled "Competencies backed": the copy test bans the artboard's phrase in the recruiter
//   app (AIV-P1-165). It counts a competency as backed only when something was proven; a claim counts zero and is the
//   hatched part of the Mix (AGENTS.md 1.6); its chip counts the assessed applications on open jobs;
// - the desk's coverage counts the competency scores of assessed applicants on open jobs, where the value page's
//   "People with evidence" counts the top candidates' real work per competency: two different measures, not a mismatch;
// - "Interviews per hire" shows "Before" (baseline), "Now" (observed) and "Target" (the pilot pass line), each with its own basis marker (Baseline for Before and Target, never "Observed"; "about N"
//   for an illustrative baseline), only when a hire has completed; before that, and when its read failed, the Kpi says "Not yet available" or why, never a figure;
//   the artboard's "Target" outline bar is drawn as a plain bar here (Vbar has one quiet tone);
// - a failed Interviews per hire card is the shared Note (tone err, with its lead word) and a real "Try again" button that
//   reads the desk again, not the Kpi's plain error text; the loading state draws one skeleton per card (DeskStatus);
// - an admin or recruiter sees all three; anyone else sees "Ready for you" and "Competencies backed" only.

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Chip, Note, Link as TextLink, Mix, Stat, ValueBasis, Vbar } from '@credalent/ui';
import type { ReactNode } from 'react';
import { figure, isApproximate } from '@/features/insights/domain/value.ts';
import type { MetricValue } from '@credalent/insights';
import type { Coverage, HireCard } from '../domain/desk.ts';

type Props = {
  needsYou: number;
  /** Calendar days the oldest waiting item has waited; null with none. */
  oldest: number | null;
  /** Null for a role with no jobs (an interviewer). */
  coverage: (Coverage & { assessed: number }) | null;
  hires: HireCard | null;
  /** Runs the desk's reads again; the failed card's "Try again". */
  onRetry: () => void;
};

export function DeskKpis({ needsYou, oldest, coverage, hires, onRetry }: Props) {
  const t = useTranslations('desk.kpi');
  const tDesk = useTranslations('desk');
  const basis = useTranslations('insights.basis');
  const observed = basis('observed');
  const notYet = basis('not_yet_available');
  const total = coverage ? coverage.backed + coverage.claim + coverage.unknown : 0;
  return (
    // One height for the row's cards (AIV-P1-787).
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-4">
      <FigureCard
        label={t('ready')}
        value={String(needsYou)}
        basis={<ValueBasis basis="observed" label={observed} />}
        detail={oldest === null ? t('nothing') : t('oldest', { days: oldest })}
        action={needsYou > 0 && <TextLink href="#needs-you">{t('seeTasks')}</TextLink>}
      />
      {coverage &&
        (total === 0 ? (
          <FigureCard
            label={t('coverage')}
            value={null}
            basis={<ValueBasis basis="not-available" label={notYet} />}
            detail={t('coverageNone')}
          />
        ) : (
          <Card
            level={2}
            contentClassName="flex flex-col gap-3"
            title={
              <span className="flex flex-wrap items-center justify-between gap-3">
                {t('coverage')}
                <Chip>{t('assessed', { count: coverage.assessed })}</Chip>
              </span>
            }
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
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
          <Card level={2} title={t('hires')} contentClassName="flex flex-col items-start gap-3">
            <Note tone="err" lead={t('hiresErrorLead')}>
              {t('hiresError')}
            </Note>
            <Button onClick={onRetry}>{tDesk('retry')}</Button>
          </Card>
        ) : hires.now.value === null ? (
          <FigureCard
            label={t(hires.groupJobsOnly ? 'hiresGroup' : 'hires')}
            value={null}
            basis={<ValueBasis basis="not-available" label={notYet} />}
            detail={t('hiresNone')}
          />
        ) : (
          <HiresCard
            title={t(hires.groupJobsOnly ? 'hiresGroup' : 'hires')}
            before={hires.before}
            now={hires.now}
            target={hires.target}
          />
        ))}
    </div>
  );
}

/** One figure under a card's own heading, with its basis marker: no figure says so in words, never a 0. */
function FigureCard({
  label,
  value,
  basis,
  detail,
  action,
}: {
  label: string;
  value: string | null;
  basis: ReactNode;
  detail: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card level={2} title={label} contentClassName="flex flex-col gap-2">
      {value !== null && <p className="text-metric text-text tabular-nums">{value}</p>}
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-meta text-text-2">
        {basis}
        <span>{detail}</span>
      </p>
      {action && <div className="pt-1 text-body">{action}</div>}
    </Card>
  );
}

const KEY = 'interviews_per_completed_hire' as const;

/** Each figure as insights words it, "about N" for an illustrative baseline; null with none. */
function useFigure() {
  const about = useTranslations('value');
  return (value: MetricValue) => {
    const text = figure(KEY, value);
    return text === null ? null : isApproximate(value) ? about('about', { value: text }) : text;
  };
}

/**
 * Before (the baseline), Now (observed) and Target (the pass line), each printed with its own basis marker: the baseline
 * and the target are never under "Observed" (AGENTS.md 1.7). An illustrative baseline reads "about N" and says so.
 */
function HiresCard({
  title,
  before,
  now,
  target,
}: {
  title: string;
  before: MetricValue;
  now: MetricValue;
  target: MetricValue;
}) {
  const t = useTranslations('desk.kpi');
  const basis = useTranslations('insights.basis');
  const note = useTranslations('insights.note');
  const northStar = useTranslations('value.northStar');
  const show = useFigure();
  const rows = [
    { key: 'before', label: t('before'), value: before, tone: undefined },
    { key: 'now', label: t('now'), value: now, tone: 'on' as const },
    { key: 'target', label: t('target'), value: target, tone: 'target' as const },
  ].flatMap((r) => {
    const text = show(r.value);
    return text === null || r.value.basis === 'not_yet_available'
      ? []
      : [{ ...r, text, number: r.value.value, basis: r.value.basis, note: r.value.note }];
  });
  return (
    // The artboard's layout: the small chart with its figures beside it, never spread over an empty card (AIV-P1-788).
    <Card level={2} title={title} contentClassName="flex flex-wrap items-start gap-5">
      <div className="w-36 shrink-0">
        <Vbar
          max={Math.max(...rows.map((r) => r.number))}
          unavailableLabel={basis('not_yet_available')}
          bars={rows.map((r) => ({ label: r.label, value: r.number, text: r.text, tone: r.tone }))}
        />
      </div>
      <ul className="flex min-w-0 flex-1 basis-40 flex-col gap-2 text-meta text-text-2">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-text">{`${r.label} ${r.text}`}</span>
            {/* The target is cut from a baseline but is not one, as the Value page's north-star card words it. */}
            <ValueBasis basis={r.basis} label={r.key === 'target' ? northStar('targetBasis') : basis(r.basis)} />
            {r.note && <span>{note(r.note)}</span>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
