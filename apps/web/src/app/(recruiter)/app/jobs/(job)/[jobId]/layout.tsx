import { forbidden, notFound } from 'next/navigation';
import { applicationLinks } from '@/features/application-links/domain/applicationLinks.ts';
import { env } from '@/server/env';
import { pilotMode } from '@/server/flags';
import { jobHeaderView } from '@/features/job-header/domain/jobHeader.ts';
import { loadJob } from './loadJob.ts';
import { JobHeaderNav } from './JobHeaderNav.tsx';

// Every job page (its seven stages and their sub-pages) shares this header (AIV-P1-011, AIV-P1-100). An unknown or other
// workspace's job is the 404 in ../not-found.tsx: a layout's notFound() reaches the boundary above it. No
// requireScreen('jobs'): granted hiring owners and interviewers open their jobs too, and job.view decides.
export default async function JobLayout({ children, params }: LayoutProps<'/app/jobs/[jobId]'>) {
  const loaded = await loadJob((await params).jobId);
  // No workspace yet: the recruiter layout shows the create-workspace page instead.
  if (!loaded) return null;
  if ('missing' in loaded) return loaded.missing === 'forbidden' ? forbidden() : notFound();
  return (
    <>
      {/* Its stage links and actions are controls, left out of a printed job page (AIV-P1-165). */}
      <div className="contents print:hidden">
        <JobHeaderNav
          view={jobHeaderView(
            loaded.header,
            loaded.hiringOwner,
            loaded.ownerChange,
            loaded.client,
            loaded.facts,
            loaded.calibration,
            // shortcut: the system clock, not the injected Clock port (AGENTS.md 3.9); take it from the port when the
            // web app has one.
            new Date(),
          )}
          canImport={loaded.canImport}
          // Only while published, and never while pilot mode closes the candidate site (AIV-P2-094).
          applyLinks={
            loaded.header.job.published && !pilotMode()
              ? applicationLinks(env().AUTH_URL, loaded.header.publicSlug ?? null)
              : null
          }
          hired={loaded.hired}
          invitedOwner={loaded.invitedOwner}
          outbound={loaded.outbound}
        />
      </div>
      {children}
    </>
  );
}
