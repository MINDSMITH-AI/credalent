import { notFound } from 'next/navigation';
import { z } from 'zod';
import { mayOpen } from '@/features/shell/services/request.ts';
import { getIntake } from '@/server/intake';
import { inActiveWorkspace } from '@/server/workspace';

// Decided here, above the page's loading boundary, so a malformed id, an id nobody has or another workspace's person is a
// real 404 response, not a streamed 200 (as the pack's layout does, AIV-P1-495); all three read alike. One light read:
// whether the person has any application (removed and archived people keep theirs, so they still open). A read error
// here reaches app/error.tsx, not the profile's own error page.
// A layout cannot read `?job=`, so a person who exists but is not on the job asked for still streams the page's own 404.
// shortcut: that case, and a hiring owner's or interviewer's unknown id (job-scoped roles skip the read: it is refused
// them, and their role cannot tell unknown from ungranted, which the page answers 403 or 404) keep the streamed
// status; upgrade by moving the job into the path.
export default async function CandidateLayout({ children, params }: LayoutProps<'/app/candidates/[candidateId]'>) {
  const { candidateId } = await params;
  if (!z.uuid().safeParse(candidateId).success) notFound();
  if (await mayOpen('candidates')) {
    // Null with no workspace: the recruiter layout shows the create-workspace page instead.
    const found = await inActiveWorkspace((ctx) => getIntake().listApplicationsOfPeople(ctx, [candidateId]));
    if (found?.value.length === 0) notFound();
  }
  return children;
}
