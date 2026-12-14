// Deviations from the R-Jobs artboard (AIV-P1-507):
// - The whole card is not one link: its pipeline cells link to each stage, and a link cannot hold links, so the job's title
//   is the card's link (to its ranking, or its scoring guide before approval, `jobHref`).
// - The pipeline's Interview and Decision cells show a dash read as "Not yet available": the job header's facts hold the
//   round and the pack's state, not a count of people per stage, so nothing is invented (AGENTS.md 1.7); add per-stage
//   counts to the facts later. "Applied" opens Add CVs for those who may import, else the ranking.
// - "On pace" reads "Nothing waiting on you" in a neutral chip: it says what is known, not a target met.
// - The pace chip is derived from facts the page holds (scoring guide approved, items waiting on the member, any
//   application), not from elapsed time; the artboard's "On pace" implies a target the app does not hold yet.
// - The ring's percentage is the assessed people with a competency backed by evidence; claims count zero, so it has no
//   dotted claim arc. It reads "Not yet available" before a scoring guide is approved or anyone is assessed.
// - Below the ring: the job's stage, hiring owner, client (agency), highest score and next action, which the Jobs table
//   carried (AIV-P1-283, AIV-P1-328) and the artboard does not draw. The artboard's dashed "Add a job" tile is left out:
//   the header's primary button is the page's one way in.
import { useTranslations } from '@credalent/i18n/react';
import {
  buttonClassName,
  Card,
  Chip,
  NotAvailable,
  Pipeline,
  Ring,
  Tile,
  ValueBasis,
  type ChipTone,
} from '@credalent/ui';
import { Briefcase, Check, Info, TriangleAlert, Upload } from 'lucide-react';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { nextStepHref } from '@/features/desk/domain/desk.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { formatScore } from '@/features/ranking/domain/score.ts';
import {
  backedPercent,
  jobHref,
  paceOf,
  pipelineCurrent,
  rowButton,
  rubricLabel,
  type JobRow,
  type Pace,
} from '../domain/jobsList.ts';

const PACE: Record<Pace, { tone: ChipTone; icon: typeof Check }> = {
  rubricFirst: { tone: 'warn', icon: TriangleAlert },
  needsYou: { tone: 'warn', icon: TriangleAlert },
  justOpened: { tone: 'info', icon: Info },
  onPace: { tone: 'neutral', icon: Check },
};

// The pipeline's four stages and the job page each links to.
const STAGES = [['applied'], ['evidence'], ['interview'], ['decision']] as const;

/** One job as its card: where people are, how much is backed by evidence, and what waits on the member. */
export function JobCard({
  row,
  canImport,
  agency,
}: {
  row: JobRow;
  canImport: boolean;
  /** An agency's workspace: a job with no client is "Our team". */
  agency: boolean;
}) {
  const t = useTranslations('jobsList');
  const pace = paceOf(row);
  const PaceIcon = PACE[pace].icon;
  const percent = backedPercent(row);
  const counts = [String(row.imported), String(row.assessed), '—', '—'];
  const places = [canImport ? 'import' : 'candidates', 'evidence', 'interviews', 'pack'] as const;
  return (
    // Six rows shared with the cards beside it (subgrid), so heads, pipelines, facts and footers line up (AIV-P1-530).
    <Card as="article" className={SUBGRID} contentClassName={`${SUBGRID} gap-y-4`}>
      <div className="flex items-center gap-3">
        <Tile>
          <Briefcase aria-hidden="true" className="size-4.5" />
        </Tile>
        <div className="min-w-0 flex-1">
          <h2 className="text-card text-text">
            {/* jobHref builds the path from the job id, which typed routes cannot check. */}
            <Link href={jobHref(row) as Route} className="underline-offset-2 hover:underline">
              {row.title}
            </Link>
          </h2>
          <span className="block text-meta text-text-2">
            {[row.client ?? (agency ? t('ourTeam') : row.team), row.location].filter(Boolean).join(' · ')}
          </span>
        </div>
      </div>
      <Pipeline
        mini
        current={pipelineCurrent(row.step)}
        stages={STAGES.map(([stage], i) => ({
          label: t(`pipeline.${stage}`),
          count: counts[i] ?? '—',
          // The two stages with no count read "Not yet available".
          ...(i >= 2 && { countLabel: t('notYetAvailableStage') }),
          href: jobPageHref(row.id, places[i] ?? 'candidates'),
        }))}
      />
      <div className="flex items-center gap-3">
        {percent === null ? (
          <NotAvailable label={t('notYetAvailable')} />
        ) : (
          <Ring
            size="inline"
            value={percent}
            percentSign={t('percentSign')}
            label={t('backedLabel', { percent, backed: row.backed, assessed: row.assessed })}
            unavailableLabel={t('notYetAvailable')}
          />
        )}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-label text-text">{t('backedByEvidence')}</span>
          {percent !== null && <ValueBasis basis="observed" label={t('observed')} />}
        </span>
      </div>
      <div>
        <Chip tone={PACE[pace].tone} icon={<PaceIcon aria-hidden="true" className="size-3.5" />}>
          {t(`pace.${pace}`)}
        </Chip>
      </div>
      <JobFacts row={row} canImport={canImport} />
    </Card>
  );
}

const SUBGRID = 'grid row-span-6 grid-rows-subgrid';

/** What the table carried: stage, client and hiring owner, the highest score and the next action. */
function JobFacts({ row, canImport }: { row: JobRow; canImport: boolean }) {
  const t = useTranslations('jobsList');
  const top = useTopScore(row);
  return (
    <>
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] content-start gap-x-3 gap-y-1.5 border-t border-border pt-3 text-meta text-text-2">
        <Fact name={t('columns.stage')}>
          <Stage row={row} />
        </Fact>
        <Fact name={t('columns.rubric')}>{t(`rubric.${rubricLabel(row.rubric)}`)}</Fact>
        <Fact name={t('columns.hiringOwner')}>{row.hiringOwner ?? t('noHiringOwner')}</Fact>
        {row.best !== undefined && <Fact name={t('columns.assessed')}>{top}</Fact>}
      </dl>
      <div className="flex min-h-11 items-center justify-between gap-3 border-t border-border pt-3 text-meta text-text-2">
        <span>{t('columns.nextAction')}</span>
        <span className="text-end font-bold text-text">
          {canImport && rowButton(row) ? <NextActionButton row={row} /> : <NextAction row={row} />}
        </span>
      </div>
    </>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt>{name}</dt>
      <dd className="font-bold text-text">{children}</dd>
    </>
  );
}

/** The highest score in the one notation, or "No one assessed yet" (AIV-P1-328). */
function useTopScore(row: JobRow) {
  const t = useTranslations();
  const top = row.best && formatScore(t, row.best);
  return (
    <>
      {top ? t('jobsList.topScore', { score: top.scale }) : t('desk.simple.noBest')}
      {top?.upTo && <span className="block">{top.upTo}</span>}
    </>
  );
}

/** The job header's current step (AIV-P1-283), so the two never disagree; a closed job reads "Closed". */
function Stage({ row }: { row: JobRow }) {
  const t = useTranslations('jobsList.stage');
  const steps = useTranslations('jobHeader.stages');
  const rounds = useTranslations('interviews');
  if (row.stage === 'closed') return t('closed');
  if (!row.step) return t('allDone');
  if (row.step === 'interviews' && row.round) return row.round.name ?? rounds('roundNumber', { n: row.round.n });
  return steps(row.step);
}

function NextAction({ row: { id, nextAction, next } }: { row: JobRow }) {
  const t = useTranslations('jobsList');
  const desk = useTranslations('desk.simple');
  if (next) {
    const label = 'count' in next ? desk(next.kind, { count: next.count }) : desk(next.kind);
    // AIV-P1-489: a link, as on My desk; the href is built from opaque ids, which typed routes cannot check.
    return (
      <Link href={nextStepHref(id, next) as Route} className="underline underline-offset-2">
        {label}
      </Link>
    );
  }
  if (!nextAction) return <NotAvailable label={t('notYetAvailable')} />;
  return nextAction.kind === 'chase_evidence'
    ? t('nextAction.chase_evidence', { count: nextAction.count })
    : t(`nextAction.${nextAction.kind}`);
}

function NextActionButton({ row }: { row: JobRow }) {
  const t = useTranslations('jobsList');
  const page = rowButton(row);
  if (!page) return null;
  return (
    // jobPageHref builds the path from the job id, which typed routes cannot check.
    // A closed job reopens from its header, on any of its pages (AIV-P1-478).
    <Link
      href={jobPageHref(row.id, page === 'reopen' ? 'rubric' : page) as Route}
      className={buttonClassName('secondary')}
    >
      {page === 'import' && <Upload aria-hidden="true" className="size-3.5" />}
      {t(page === 'import' ? 'import' : page === 'reopen' ? 'reopen' : 'nextAction.approve_rubric')}
    </Link>
  );
}
