import { notFound } from 'next/navigation';
import { encodeOrigin, parseOrigin, resolveOrigin } from '@/features/interviews/domain/origin.ts';
import { loadLiveTasks } from '@/features/live-task/services/loadLiveTasks.ts';
import { loadScorecard } from '@/features/scorecard/services/loadScorecard.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { interviewMetadata } from '../metadata.ts';
import { LiveClient } from './LiveClient.tsx';

export const generateMetadata = interviewMetadata('scorecard.live.pageTitle');

// The live interview page (AIV-P1-196), at /app/interviews/[interviewId]/live: the scorecard laid out for use during
// the call. loadScorecard decides who may open it, as for the scorecard page: 404 for an interview of another
// workspace, of a job the member is not granted or, for an interviewer, not their own. It calls no model.
export default async function LiveInterviewPage({
  params,
  searchParams,
}: PageProps<'/app/interviews/[interviewId]/live'>) {
  await requireScreen('interviews');
  const { interviewId } = await params;
  const scorecard = await loadScorecard(interviewId);
  if (!scorecard) return null;
  if (scorecard === 'notFound') notFound();
  const origin = parseOrigin((await searchParams).from);
  const trail = resolveOrigin(origin, scorecard);
  return (
    <LiveClient
      key={interviewId}
      data={scorecard}
      liveTasks={await loadLiveTasks(interviewId)}
      trail={trail}
      {...(origin && !trail.fallback && { from: encodeOrigin(origin) })}
    />
  );
}
