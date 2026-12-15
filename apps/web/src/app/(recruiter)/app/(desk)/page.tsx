import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageLayout } from '@credalent/ui';
import { AddCvsChooser } from '@/features/desk/components/AddCvsChooser.tsx';
import { JobCards } from '@/features/desk/components/JobCards.tsx';
import { PipelineChart } from '@/features/desk/components/PipelineChart.tsx';
import { MovingOnItsOwn } from '@/features/desk/components/MovingOnItsOwn.tsx';
import { needsYou } from '@/features/desk/domain/desk.ts';
import { loadDesk } from '@/features/desk/services/loadDesk.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { switchWorkspace } from '@/features/shell/services/switchWorkspace.ts';
import { screenMetadata } from '../Placeholder.tsx';
import { DeskAgentStrip } from './DeskAgentStrip.tsx';
import { DeskKpisView } from './DeskKpisView.tsx';
import { DeskActionCards } from './DeskActionCards.tsx';

export const generateMetadata = screenMetadata('desk');

// My desk, from the Credalent Blue artboard R-Desk 2.1 (docs/01-design/artboards/R-Desk.dc.html) in Simple mode
// (AIV-P1-266, S.1; AIV-P1-506). Deviations from the artboard, each with its reason:
// - the h1 stays "My desk", the navigation label (PageHeader rule; ten e2e specs find it), and the greeting with the
//   member's first name leads the line under it; the artboard's date button is the day in that line, not a control;
// - "Add CVs" opens the only open job's Add CVs page, or asks "Which job?" (AIV-P1-489), as CVs are added to a job; it
//   shows only to admins and recruiters, and a desk with no open job leads with the Empty state's "Add a job" instead;
// - the assistant strip shows for admins and recruiters only (the ones who can ask); its questions open Ask Credalent
//   through the shared `useAskAssistant`;
// - from 1280 px the desk fits one screen (owner, 15 Dec 2026): "Needs you" and "Moving on its own" sit left and the
//   pipeline chart over "Jobs by pace" right, each list scrolling inside its column, not the page; the chart is not on
//   the artboard;
// - what waits on others has no artboard place: it sits under "Needs you" as "Moving on its own", collapsed;
// - an empty desk points to the demo workspace under "No open jobs yet." (AIV-P1-295, the owner's decision on #1027).
// Each card's own deviations are in its component's header.
export default async function DeskPage() {
  const member = await requireScreen('desk');
  const [desk, t] = await Promise.all([loadDesk(), getTranslations(defaultLocale, defaultTimeZone)]);
  if (!desk) return null;
  const jobs = desk.jobs ?? [];
  const firstName = member.name.split(' ')[0] ?? '';
  const you = desk.you.map((i) => i.age);
  const mix = jobs.reduce(
    (sum, j) => ({
      backed: sum.backed + j.coverage.backed,
      claim: sum.claim + j.coverage.claim,
      unknown: sum.unknown + j.coverage.unknown,
      assessed: sum.assessed + j.assessed,
    }),
    { backed: 0, claim: 0, unknown: 0, assessed: 0 },
  );
  return (
    <PageLayout
      className="xl:h-[max(42rem,calc(100dvh-9.25rem))]"
      title={t('shell.nav.desk')}
      description={
        <>
          <span className="font-bold text-text">{`${t('desk.simple.title', { part: desk.part, named: firstName ? 'yes' : 'no', name: firstName })}.`}</span>{' '}
          <span>{t('desk.simple.lead', { today: desk.today, count: needsYou(desk) })}</span>
        </>
      }
      actions={
        desk.canAddJob && jobs.length > 0 && <AddCvsChooser jobs={jobs.map((j) => ({ id: j.jobId, title: j.title }))} />
      }
      agent={<DeskAgentStrip />}
    >
      <DeskKpisView
        needsYou={needsYou(desk)}
        oldest={you.length ? Math.max(...you) : null}
        coverage={desk.jobs ? mix : null}
        hires={desk.hires}
      />
      {/* From 1280 px the desk is one screen (owner, 15 Dec 2026): the lists scroll inside their own column, the chart
          and the KPIs stay in view. Under 1280 px, or a window under 42 rem tall, the page scrolls as one column. */}
      <div className="grid gap-6 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-6 xl:min-h-0 xl:overflow-y-auto">
          <DeskActionCards items={desk.you} clients={desk.clientsReceived} answered={desk.answered} />
          <MovingOnItsOwn items={desk.others} />
        </div>
        <div className="flex min-w-0 flex-col gap-6 xl:min-h-0">
          <PipelineChart jobs={jobs} />
          {desk.jobs && (
            <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
              <JobCards jobs={desk.jobs} demo={desk.demo} switchTo={switchWorkspace} addJob={desk.canAddJob} />
            </div>
          )}
        </div>
      </div>
    </PageLayout>
  );
}
