import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, PageHeader, UploadIcon } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { DeskAgent } from '@/features/desk/components/DeskAgent.tsx';
import { DeskKpis } from '@/features/desk/components/DeskKpis.tsx';
import { JobCards } from '@/features/desk/components/JobCards.tsx';
import { MovingOnItsOwn } from '@/features/desk/components/MovingOnItsOwn.tsx';
import { needsYou } from '@/features/desk/domain/desk.ts';
import { loadDesk } from '@/features/desk/services/loadDesk.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { switchWorkspace } from '@/features/shell/services/switchWorkspace.ts';
import { screenMetadata } from '../Placeholder.tsx';
import { DeskActionCards } from './DeskActionCards.tsx';

export const generateMetadata = screenMetadata('desk');

// My desk, from the Credalent Blue artboard R-Desk 2.1 (docs/01-design/artboards/R-Desk.dc.html) in Simple mode
// (AIV-P1-266, S.1; AIV-P1-506). Deviations from the artboard, each with its reason:
// - the h1 stays "My desk", the navigation label (PageHeader rule; ten e2e specs find it), and the greeting with the
//   member's first name leads the line under it; the artboard's date button is the day in that line, not a control;
// - "Add CVs" opens the only open job's Add CVs page, or Jobs to choose one, as CVs are added to a job; it shows only to
//   admins and recruiters, and a desk with no open job leads with the Empty state's "Add a job" instead;
// - the assistant strip shows for admins and recruiters only (the ones who can ask); its questions open Ask Credalent
//   once the composition passes `onAsk` (the integration step wires it);
// - what waits on others has no artboard place: it sits under "Needs you" as "Moving on its own", collapsed;
// - an empty desk points to the demo workspace under "No open jobs yet." (AIV-P1-295, the owner's decision on #1027).
// Each card's own deviations are in its component's header.
export default async function DeskPage() {
  const member = await requireScreen('desk');
  const [desk, t] = await Promise.all([loadDesk(), getTranslations(defaultLocale, defaultTimeZone)]);
  if (!desk) return null;
  const jobs = desk.jobs ?? [];
  const [only] = jobs;
  const addCvs = (jobs.length === 1 && only ? `/app/jobs/${only.jobId}/import` : '/app/jobs') as Route;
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
    <>
      <PageHeader
        title={t('shell.nav.desk')}
        description={
          <>
            <span className="font-semibold text-text">{`${t('desk.simple.title', { part: desk.part, name: member.name.split(' ')[0] ?? '' })}.`}</span>{' '}
            <span>{t('desk.simple.lead', { today: desk.today, count: needsYou(desk) })}</span>
          </>
        }
        actions={
          desk.canAddJob &&
          jobs.length > 0 && (
            <Link href={addCvs} className={buttonClassName('primary')}>
              <UploadIcon />
              {t('desk.simple.addCvs')}
            </Link>
          )
        }
      />
      <div className="flex flex-col gap-6">
        {desk.canAddJob && <DeskAgent />}
        <DeskKpis
          needsYou={needsYou(desk)}
          oldest={you.length ? Math.max(...you) : null}
          coverage={desk.jobs ? mix : null}
          hires={desk.hires}
        />
        <DeskActionCards items={desk.you} clients={desk.clientsReceived} answered={desk.answered} />
        <MovingOnItsOwn items={desk.others} />
        {desk.jobs && (
          <JobCards
            jobs={desk.jobs}
            demo={desk.demo}
            switchTo={switchWorkspace}
            addJob={desk.canAddJob ? t('desk.addJob') : undefined}
          />
        )}
      </div>
    </>
  );
}
