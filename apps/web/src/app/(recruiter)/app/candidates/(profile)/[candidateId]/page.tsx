import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { forbidden, notFound } from 'next/navigation';
import { ChooseJob } from '@/features/evidence-profile/components/ChooseJob.tsx';
import { interviewAction, neighbours, offers } from '@/features/evidence-profile/domain/actions.ts';
import { weakestTwo } from '@/features/evidence-profile/domain/simple.ts';
import { loadHistory, loadRoles } from '@/features/evidence-profile/services/loadHistory.ts';
import { loadNotes } from '@/features/evidence-profile/services/loadNotes.ts';
import { loadPracticalFacts } from '@/features/evidence-profile/services/loadPracticalFacts.ts';
import { loadProfile } from '@/features/evidence-profile/services/loadProfile.ts';
import { loadProbes, loadQuestions } from '@/features/evidence-profile/services/loadQuestions.ts';
import { loadRequestState, loadRequestStatus } from '@/features/evidence-requests/services/loadRequestStatus.ts';
import { loadFollowUpPolicy } from '@/features/evidence-requests/services/loadFollowUpPolicy.ts';
import { liveRows } from '@/features/ranking/domain/ranking.ts';
import { loadRanking } from '@/features/ranking/services/loadRanking.ts';
import { noAccessMetadata } from '@/features/status-page/components/InAppNotFound.tsx';
import { mayOpen } from '@/features/shell/services/request.ts';
import { outboundOn } from '@/server/notifications';
import { cache, Suspense } from 'react';
import { z } from 'zod';
import { RequestAnswersLoading } from '@/features/evidence-profile/components/RequestAnswers.tsx';
import { ProfileAnswers } from './ProfileAnswers.tsx';
import { ProfileToldUs } from './ProfileToldUs.tsx';
import { ProfileEmails } from './ProfileEmails.tsx';
import { ProfileFacts } from './ProfileFacts.tsx';
import { ProfileLive, type ProfileNext } from './ProfileLive.tsx';
import { ProfileNotes } from './ProfileNotes.tsx';
import { ProfileQuestions } from './ProfileQuestions.tsx';

const profileOnce = cache(loadProfile);
const rolesOnce = cache(loadRoles);

// The title names the page, never the person: it reaches the browser's history (AGENTS.md 1.2). A 404 is decided here
// too, from the same cached reads as the page: Next keeps this title over the not-found page's own otherwise.
export const generateMetadata = async ({
  params,
  searchParams,
}: PageProps<'/app/candidates/[candidateId]'>): Promise<Metadata> => {
  const { candidateId } = await params;
  const { job } = await searchParams;
  if (typeof job === 'string') {
    const profile = await profileOnce(candidateId, job);
    if (profile === 'notFound') notFound();
    if (profile === 'forbidden') return noAccessMetadata();
  } else if (!z.uuid().safeParse(candidateId).success || (await rolesOnce(candidateId))?.jobs.length === 0) notFound();
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('candidateProfile.title') };
};

// The top of the candidate evidence profile for one job (AIV-P1-043), at /app/candidates/[candidateId]?job=[jobId].
// No requireScreen('candidates'): that section is the all-candidates list (AIV-P1-048), for admins and recruiters only.
// This page is open to a job's granted hiring owners and interviewers too, as the job pages are, and loadProfile decides
// through the member's job scope: 403 for an ungranted job, 404 for a candidate the job does not have.
export default async function CandidateProfilePage({
  params,
  searchParams,
}: PageProps<'/app/candidates/[candidateId]'>) {
  const { job, request } = await searchParams;
  const { candidateId } = await params;
  // AIV-P1-495: no job in the address asks which one; loadRoles lists only the jobs the member may see, none is a 404.
  if (typeof job !== 'string') {
    if (!z.uuid().safeParse(candidateId).success) notFound();
    const [roles, t] = await Promise.all([rolesOnce(candidateId), getTranslations(defaultLocale, defaultTimeZone)]);
    if (!roles) return null;
    if (roles.jobs.length === 0) notFound();
    return (
      <ChooseJob
        title={t('candidateProfile.chooseJob.title')}
        lead={t('candidateProfile.chooseJob.lead')}
        jobs={roles.jobs}
      />
    );
  }
  const profile = await profileOnce(candidateId, job);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!profile) return null;
  if (profile === 'forbidden') forbidden();
  if (profile === 'notFound') notFound();
  // "Needs live verification" (AIV-P1-113): read only after the profile's own checks passed; null when the candidate
  // has no result on the approved rubric version, so there is nothing to verify yet.
  const questions = await loadQuestions(candidateId, profile.jobId);
  // The interview guide's "Walk through ..." probes (AIV-P2-003), for evidence the candidate could not share.
  const probes = await loadProbes(candidateId, profile.jobId);
  // The job's team notes (AIV-P1-208): never read by the ranking or the AI; listNotes authorises the job again.
  const notes = await loadNotes(candidateId, profile.jobId);
  // The application's practical facts (AIV-P2-163): never read by the ranking or the AI; intake authorises the job again.
  const facts = await loadPracticalFacts(profile.applicationId, profile.jobId);
  // The job's ranking as its page lists it (AIV-P1-165 §11, §12): its order is Previous and Next, and this
  // candidate's row is what "Choose for interview", "Add to shortlist" and "Start interview" act on, and its rows are
  // Simple mode's "#1 of 21" (AIV-P1-264). The ranking
  // gives the bulk actions to admins and recruiters only, decided on the server (AGENTS.md 1.3).
  // shortcut: reads the whole ranking, as its page does, to place one candidate in it; add a neighbours read to
  // assessment if a job's ranking grows past ~500.
  const ranking = await loadRanking(profile.jobId);
  const listed = ranking && ranking !== 'notFound' ? ranking : null;
  const row = listed?.rows.find((r) => r.personId === candidateId) ?? null;
  const may = (action: 'chooseForInterview' | 'addToPack') => listed?.bulkActions.includes(action) ?? false;
  const next: ProfileNext = {
    row,
    // The job's rows still on it (AIV-P1-465): "#1 of 21", the top pick and Previous / Next never count the removed.
    rows: liveRows(listed?.rows ?? []),
    packs: listed?.packs ?? [],
    offers: offers(row ?? undefined, { choose: may('chooseForInterview'), pack: may('addToPack') }),
    canRemove: listed?.canRemove === true,
    // Starting an interview from here is for the members who plan them; an interviewer starts theirs from Interviews.
    interview: may('chooseForInterview') ? interviewAction(row ?? undefined) : null,
    ...neighbours(liveRows(listed?.rows ?? []), candidateId, profile.jobId),
  };
  return (
    <ProfileLive
      profile={profile}
      candidateId={candidateId}
      linkCandidates={await mayOpen('candidates')}
      canSendEvidence={outboundOn()}
      followUpPolicy={await loadFollowUpPolicy()}
      next={next}
      // Read only after the profile's own checks passed (AIV-P1-046); each read authorises its jobs again.
      history={await loadHistory(candidateId, profile.jobId)}
      roles={await rolesOnce(candidateId)}
      openRequest={request === 'open'}
      // "Answers to your request" (AIV-P1-276): streamed in, so the profile never waits on it.
      answers={
        <>
          <Suspense fallback={<RequestAnswersLoading />}>
            <ProfileAnswers candidateId={candidateId} jobId={profile.jobId} />
          </Suspense>
          {/* "You told us" (AIV-P2-163): no skeleton, as most profiles have none and one would flash. */}
          <Suspense fallback={null}>
            <ProfileToldUs candidateId={candidateId} jobId={profile.jobId} />
          </Suspense>
          {/* "Emails" (AIV-P2-073): what was sent to them about this job, streamed in so the profile never waits on it. */}
          {/* No skeleton: the block is absent for interviewers and hiring owners, so one would flash for them. */}
          <Suspense fallback={null}>
            <ProfileEmails candidateId={candidateId} jobId={profile.jobId} />
          </Suspense>
        </>
      }
      // "Not delivered" (AIV-P1-170) and the candidate-confirmed login (AIV-P1-187): only for the members who send
      // requests, whom the evidence module authorises; a hiring owner sees the chip alone (AIV-P2-163).
      requestStatus={await (profile.canRequestEvidence ? loadRequestStatus : loadRequestState)(
        candidateId,
        profile.jobId,
      )}
      facts={
        facts && (
          // Keyed by the application: another job's profile starts its dialog from that application's facts.
          <ProfileFacts key={`facts:${facts.applicationId}`} data={facts} />
        )
      }
      notes={
        notes && (
          <ProfileNotes
            // Its own prefix: it sits beside "Interview questions" in one list, whose key is the same pair.
            key={`notes:${candidateId}:${profile.jobId}`}
            candidateId={candidateId}
            jobId={profile.jobId}
            notes={notes}
          />
        )
      }
    >
      {questions && (
        // Keyed by candidate and job: another job's profile (only `?job=` changes) starts from its own stored set.
        <ProfileQuestions
          key={`${candidateId}:${profile.jobId}`}
          candidateId={candidateId}
          jobId={profile.jobId}
          initial={questions}
          canRateAi={profile.canRateAi}
          probes={probes}
          areas={weakestTwo(row?.score?.investigate ?? [])}
        />
      )}
    </ProfileLive>
  );
}
