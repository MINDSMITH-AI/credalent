import { featureState } from '@/server/features';
import { inActiveWorkspace } from '@/server/workspace';
import { notFound } from 'next/navigation';
import { encodeOrigin, parseOrigin, resolveOrigin } from '@/features/interviews/domain/origin.ts';
import { loadInterviewHistory } from '@/features/evidence-profile/services/loadHistory.ts';
import { loadSkillQuestions } from '@/features/evidence-profile/services/loadSkillQuestions.ts';
import { loadSummary } from '@/features/interview-summary/services/loadSummary.ts';
import { loadLiveTasks } from '@/features/live-task/services/loadLiveTasks.ts';
import { loadScorecard } from '@/features/scorecard/services/loadScorecard.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { interviewMetadata } from './metadata.ts';
import { ScorecardClient } from './ScorecardClient.tsx';
import { SkillQuestionsClient } from './SkillQuestionsClient.tsx';

export const generateMetadata = interviewMetadata('scorecard.pageTitle');

// One interview's scorecard (AIV-P2-004), at /app/interviews/[interviewId]. Loading and error states: loading.tsx and
// error.tsx beside this page. Every role opens Interviews; loadScorecard decides through the interviews contract: 404
// for an interview of another workspace, of a job the member is not granted or, for an interviewer, not their own.
// It reads stored data only and calls no model. The meeting-summary panel (AIV-P1-115) goes inside <ScorecardClient>,
// for the people who may act on the interview's summary: loadSummary is null for anyone else.
export default async function ScorecardPage({ params, searchParams }: PageProps<'/app/interviews/[interviewId]'>) {
  await requireScreen('interviews');
  const { interviewId } = await params;
  const scorecard = await loadScorecard(interviewId);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!scorecard) return null;
  if (scorecard === 'notFound') notFound();
  // AIV-P1-710: where it was opened from, checked against this interview; the links come from the server, not the URL.
  const query = await searchParams;
  const origin = parseOrigin(query.from);
  const trail = resolveOrigin(origin, scorecard);
  // Keyed by interview: another interview's page starts from its own draft.
  const summary = await loadSummary(interviewId);
  // The Audit trail card (AIV-P1-046): the candidate's score history for the job, read after the scorecard's own checks.
  const history = await loadInterviewHistory(interviewId);
  // The live task panel (AIV-P2-055): null for who does not hold the scorecard.
  const liveTasks = await loadLiveTasks(interviewId);
  // AIV-P5-043: without the live assistant there is no way in from here (the page itself is locked too).
  const liveAllowed = !(await inActiveWorkspace((ctx) => featureState(ctx, 'interviews.live')))?.value.lock;
  // AIV-P1-564: a question per skill gap, read after the scorecard's own checks.
  const skillQuestions = await loadSkillQuestions(interviewId);
  return (
    <>
      <ScorecardClient
        skills={<SkillQuestionsClient questions={skillQuestions} />}
        key={interviewId}
        data={scorecard}
        summary={summary}
        history={history}
        liveTasks={liveTasks}
        liveAllowed={liveAllowed}
        trail={trail}
        {...(origin && !trail.fallback && { from: encodeOrigin(origin) })}
        {...(query.tab === 'review' && { tab: query.tab })}
      />
    </>
  );
}
