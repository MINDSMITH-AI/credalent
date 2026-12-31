import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageLayout } from '@credalent/ui';
import { AddCvsChooser } from '@/features/desk/components/AddCvsChooser.tsx';
import { JobCards } from '@/features/desk/components/JobCards.tsx';
import { EvidenceByJob } from '@/features/desk/components/EvidenceByJob.tsx';
import { PipelineChart } from '@/features/desk/components/PipelineChart.tsx';
import { MovingOnItsOwn } from '@/features/desk/components/MovingOnItsOwn.tsx';
import { WaitingChart } from '@/features/desk/components/WaitingChart.tsx';
import { needsYou } from '@/features/desk/domain/desk.ts';
import { loadDesk } from '@/features/desk/services/loadDesk.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { switchWorkspace } from '@/features/shell/services/switchWorkspace.ts';
import { screenMetadata } from '../Placeholder.tsx';
import { DeskAgentStrip } from './DeskAgentStrip.tsx';
import { DeskKpisView } from './DeskKpisView.tsx';
import { DeskActionCards } from './DeskActionCards.tsx';
import { FirstSteps } from '@/features/desk/components/FirstSteps.tsx';

export const generateMetadata = screenMetadata('desk');

// My desk, from the Credalent Blue artboard R-Desk 2.1 (docs/01-design/artboards/R-Desk.dc.html) in Simple mode
// (AIV-P1-266, S.1; AIV-P1-506). Deviations from the artboard, each with its reason:
// - the h1 stays "My desk", the navigation label (PageHeader rule; ten e2e specs find it), and the greeting with the
//   member's first name leads the line under it; the artboard's date button is the day in that line, not a control;
// - "Add CVs" opens the only open job's Add CVs page, or asks "Which job?" (AIV-P1-489), as CVs are added to a job; it
//   shows only to admins and recruiters, and a desk with no open job leads with the Empty state's "Add a job" instead;
// - the assistant strip shows for admins and recruiters only (the ones who can ask); its questions open Ask Credalent
//   through the shared `useAskAssistant`;
// - three charts (pipeline, evidence by job, how long things have waited) sit above the lists, and from 1280 px the two
//   lists sit side by side (owner, 15 Dec 2026); the charts are not on the artboard;
// - what waits on others has no artboard place: it sits under "Needs you" as "Moving on its own", collapsed;
// - an empty desk points to the demo workspace under "No open jobs yet." (AIV-P1-295, the owner's decision on #1027);
// - with no job at all, who adds jobs sees their first steps in place of the empty cards (AIV-P1-786).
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
      {desk.noJob && desk.canAddJob ? (
        <FirstSteps canInvite={desk.canInvite} demo={desk.demo} switchTo={switchWorkspace} />
      ) : (
        <>
          <DeskKpisView
            needsYou={needsYou(desk)}
            oldest={you.length ? Math.max(...you) : null}
            coverage={desk.jobs ? mix : null}
            hires={desk.hires}
          />
          {/* Charts first, then the two lists side by side from 1280 px; the page scrolls as a whole (owner, 15 Dec 2026). */}
          {/* A chart with nothing to draw leaves no hole in the row. */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-6 empty:hidden">
            <PipelineChart jobs={jobs} />
            <EvidenceByJob jobs={jobs} />
            <WaitingChart ages={you} />
          </div>
          {/* R-Desk's split, 1.76 to 1; with no jobs card the lists take the whole width (AIV-P1-787). */}
          <div className={`grid items-start gap-6 ${desk.jobs ? 'xl:grid-cols-[minmax(0,1.76fr)_minmax(0,1fr)]' : ''}`}>
            <div className="flex min-w-0 flex-col gap-6">
              <DeskActionCards items={desk.you} clients={desk.clientsReceived} answered={desk.answered} />
              <MovingOnItsOwn items={desk.others} />
            </div>
            {desk.jobs && (
              <JobCards jobs={desk.jobs} demo={desk.demo} switchTo={switchWorkspace} addJob={desk.canAddJob} />
            )}
          </div>
        </>
      )}
    </PageLayout>
  );
}
