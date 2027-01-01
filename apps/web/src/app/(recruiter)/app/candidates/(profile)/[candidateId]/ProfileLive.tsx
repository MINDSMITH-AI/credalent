'use client';

import type { FollowUpPolicy } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { SuccessBanner } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useFeedbackController } from '@/features/ai-feedback';
import { useAskAssistant } from '@/features/assistant';
import { useCvRetryController, useLiveRefresh, useRereadController } from '@/features/evidence-profile';
import type { HistoryView, RolesView } from '@/features/evidence-profile/domain/history.ts';
import { CandidateProfile } from '@/features/evidence-profile/components/CandidateProfile.tsx';
import {
  nextStepState,
  type interviewAction,
  type neighbours,
  type offers,
} from '@/features/evidence-profile/domain/actions.ts';
import { inProgressCv } from '@/features/evidence-profile/domain/cvStatus.ts';
import { AddWorkLink } from '@/features/evidence/components/AddWorkLink.tsx';
import { useAddWorkLinkController } from '@/features/evidence/hooks/useAddWorkLinkController.ts';
import { EvidenceRequestPreview } from '@/features/evidence-requests/components/EvidenceRequestPreview.tsx';
import { RequestStatusLine } from '@/features/evidence-requests/components/RequestStatusLine.tsx';
import { useEvidenceRequestController } from '@/features/evidence-requests/hooks/useEvidenceRequestController.ts';
import type { ProfileRequestStatus } from '@/features/evidence-requests/services/loadRequestStatus.ts';
import type { ProfileData } from '@/features/evidence-profile/domain/profile.ts';
import { useContradictionController } from '@/features/evidence-profile/hooks/useContradictionController.ts';
import { useDuplicateController } from '@/features/evidence-profile/hooks/useDuplicateController.ts';
import { clearHashTarget, useHashTarget } from '@/features/evidence-profile/hooks/useHashTarget.ts';
import { useNameController } from '@/features/evidence-profile/hooks/useNameController.ts';
import { PlanNextOutcomeLine, PlanNextRound } from '@/features/interviews/components/PlanNextRound.tsx';
import { scorecardHref, type NextRoundOffer } from '@/features/interviews/domain/interviews.ts';
import { useOriginToken } from '@/features/interviews/hooks/useOriginToken.ts';
import { usePlanNextController } from '@/features/interviews/hooks/usePlanNextController.ts';
import { useStartController } from '@/features/interviews/hooks/useStartController.ts';
import { AddToPack } from '@/features/ranking/components/AddToPack.tsx';
import { AssessPreview } from '@/features/ranking/components/AssessFully.tsx';
import { retryCv } from '@/features/evidence-profile/services/retryCv.ts';
import type { AssessWhy } from '@/features/ranking/domain/assessFully.ts';
import { useAssessFullyController } from '@/features/ranking/hooks/useAssessFullyController.ts';
import { ChooseForInterview, ChooseOutcome } from '@/features/ranking/components/ChooseForInterview.tsx';
import { ArchiveDialog, useArchiveController } from '@/features/people';
import { packHref } from '@/features/ranking/domain/pack.ts';
import type { CandidateRow, PackChoice } from '@/features/ranking/domain/ranking.ts';
import { useChooseController } from '@/features/ranking/hooks/useChooseController.ts';
import { usePackController } from '@/features/ranking/hooks/usePackController.ts';
import { ProfileRemoval, RemoveFromJob, useRemoveFromJobController } from '@/features/remove-from-job';

// AIV-P1-465 deviation: no artboard draws Remove from job or Restore to job here; placed as the ticket says until the canvas does.
/** What the profile's header acts on, decided on the server from the job's ranking and the member's role. */
export type ProfileNext = {
  /** The candidate's row of the ranking, which the ranking's own previews read; null when the ranking does not list them. */
  row: CandidateRow | null;
  /** Every row of the job's ranking, in its order: Simple mode's "#1 of 21", dot plot and top pick (AIV-P1-264). */
  rows: CandidateRow[];
  packs: PackChoice[];
  offers: ReturnType<typeof offers>;
  /** Admins and recruiters, who may remove the application from the job and restore it (AIV-P1-465). */
  canRemove: boolean;
  interview: ReturnType<typeof interviewAction>;
  /** The round to plan after a recommended one (AIV-P1-784); null when there is none to offer. */
  nextRound: NextRoundOffer | null;
} & ReturnType<typeof neighbours>;

const nothing = () => {};

/**
 * The profile with its CV's "Try again" (AIV-P1-134), refreshing itself while the CV is read or assessed, so it shows
 * the name and scores once scoring finishes, without a reload (AIV-P1-165 §7, §11). "Choose for interview" and "Add to
 * shortlist" (AIV-P1-264) open the ranking's own previews of "Choose for interview" and "Add to decision pack" for this
 * one candidate: nothing changes until a person confirms (AGENTS.md 1.5). "Request evidence" opens the request's preview (AIV-P1-038); only its Send sends (AIV-P1-039), or, with sending off, creates it for the recruiter to send by a copied link (AIV-P1-204).
 */
export function ProfileLive({
  profile,
  candidateId,
  linkCandidates,
  fromInbox,
  canSendEvidence,
  followUpPolicy,
  next,
  history,
  roles,
  notes,
  facts,
  answers,
  openRequest = false,
  requestStatus,
  children,
}: {
  profile: ProfileData;
  candidateId: string;
  linkCandidates: boolean;
  fromInbox: boolean;
  /** Whether sending is on here (OUTBOUND, AIV-P1-165): off, the request is created and its link copied (AIV-P1-204). */
  canSendEvidence: boolean;
  /** The workspace's follow-up policy, which the request preview states (AIV-P1-107). */
  followUpPolicy: FollowUpPolicy;
  next: ProfileNext;
  history: HistoryView | null;
  roles: RolesView | null;
  /** "Notes" (AIV-P1-208), below the interview history. */
  notes?: ReactNode;
  /** "Practical facts" (AIV-P2-163), below "Notes". */
  facts?: ReactNode;
  /** "Answers to your request" (AIV-P1-276), under "The proof behind it". */
  answers?: ReactNode;
  /** My desk's "Step in" (AIV-P2-017): focus "Request evidence" on arrival; a URL never opens or creates anything. */
  openRequest?: boolean;
  /** The candidate's request (AIV-P2-163, AIV-P1-170, AIV-P1-466), absent for members who send no requests. */
  requestStatus?: ProfileRequestStatus | undefined;
  children?: ReactNode;
}) {
  const t = useTranslations('ranking');
  useLiveRefresh(profile.cv !== null && inProgressCv(profile.cv));
  const ask = useAskAssistant();
  const retry = useCvRetryController();
  const reread = useRereadController(profile.cvDownloads?.flatMap((cv) => cv.reread ?? []) ?? []);
  const target = useHashTarget();
  const { jobId } = profile;
  const rows = next.row ? [next.row] : [];
  const choose = useChooseController({ jobId, rows }, nothing);
  const pack = usePackController(
    { jobId, rows, packs: next.packs },
    t('pack.defaultName', { job: profile.jobTitle }),
    nothing,
  );
  const start = useStartController();
  const planNext = usePlanNextController();
  // The scorecard returns to this profile (AIV-P1-710).
  const from = useOriginToken();
  const feedback = useFeedbackController();
  const rename = useNameController({ candidateId, jobId }, profile.fileName ? '' : (profile.name ?? ''));
  const resolve = useDuplicateController();
  const contradictions = useContradictionController();
  const request = useEvidenceRequestController({
    jobId,
    jobTitle: profile.jobTitle,
    canSend: canSendEvidence,
    policy: followUpPolicy,
  });
  // The action's revalidatePath brings the new page, badge and all (AIV-P2-140).
  const archive = useArchiveController(nothing);
  const removal = useRemoveFromJobController();
  const addLink = useAddWorkLinkController(profile.applicationId);
  const { row, interview } = next;
  const assess = useAssessFullyController();
  // A person named since their CV stopped is assessed only after a preview (AIV-P1-800), by the run "Re-assess" queues.
  const reassess = useAssessFullyController({
    assessFully: async () => {
      const result = await retryCv({ kind: 'reassess', candidateId, jobId });
      return result.ok || result.error === 'refused' ? result : { ok: false, error: 'failed' };
    },
  });
  // AIV-P2-161: interview and evidence request wait for the assessment, so they open its preview and say why; "Assess
  // fully" itself opens it with no why (AIV-P2-164).
  const assessFirst = (why?: AssessWhy) => () => {
    choose.onCancel();
    pack.onCancel();
    removal.onCancel();
    assess.onOpen([{ candidateId, jobId, name: profile.name }], why);
  };
  // AIV-P1-465: this candidate's application on the job, as Remove and Restore act on it.
  const removalTarget = row && {
    applicationId: row.id,
    candidateId,
    jobId,
    jobTitle: profile.jobTitle,
    name: profile.name,
  };
  return (
    <CandidateProfile
      ask={ask}
      view={{ status: 'ready', ...profile }}
      glance={{ row: next.row, rows: next.rows }}
      linkCandidates={linkCandidates}
      fromInbox={fromInbox}
      history={history}
      roles={roles}
      notes={notes}
      facts={facts}
      answers={answers}
      feedback={profile.canRateAi ? feedback : undefined}
      retry={
        profile.cv?.named
          ? { ...retry, onRetry: () => reassess.onOpen([{ candidateId, jobId, name: profile.name }]) }
          : retry
      }
      reread={reread}
      rename={profile.canRename ? rename : undefined}
      onArchive={
        profile.canArchive
          ? () =>
              void archive.onPreview(profile.archived ? 'restore' : 'archive', [
                { id: candidateId, name: profile.name },
              ])
          : undefined
      }
      addLink={
        profile.canAddLink && {
          onOpen: () => addLink.onOpenChange(true),
          dialog: <AddWorkLink triggerless view={addLink} name={profile.name ?? t('unnamed')} />,
        }
      }
      resolve={resolve}
      contradictions={profile.canResolveContradictions ? contradictions : undefined}
      target={target}
      onTargetClosed={clearHashTarget}
      actions={{
        // AIV-P2-164: someone held leads with "Assess fully"; "Choose for interview" stays, opening the same preview.
        // `row.assess` is the ranking's: the server offers it to admins and recruiters on an open job only.
        assess: profile.held && row?.assess && !assess.queued.has(candidateId) ? assessFirst() : null,
        invite:
          next.offers.invite && row
            ? profile.held
              ? assessFirst('interview')
              : () => {
                  removal.onCancel();
                  choose.onPreview([row.id]);
                }
            : null,
        shortlist:
          next.offers.shortlist && row
            ? () => {
                removal.onCancel();
                pack.onPreview([row.id]);
              }
            : null,
        interview:
          interview &&
          (interview.kind === 'start'
            ? { kind: 'start', pending: start.pending, onStart: () => start.onStart(interview.interviewId, from) }
            : { kind: 'open', href: scorecardHref(interview.interviewId, from) }),
        nextRound: next.nextRound,
        previous: next.previous,
        next: next.next,
        requestEvidence: profile.canRequestEvidence
          ? profile.held
            ? assessFirst('request')
            : () => request.onOpen([{ candidateId, name: profile.name }])
          : null,
        focusRequestEvidence: openRequest,
        requestedAt: requestStatus?.requestedAt ?? null,
        // A read-only viewer (hiring owner) gets the chip alone, with no next step to take (AIV-P2-163).
        requestState: nextStepState(requestStatus),
        requestFailure: requestStatus?.notDelivered ?? null,
        // One competency's ask (AIV-P1-455): the same preview, asking for that competency.
        requestCompetency: profile.canRequestEvidence
          ? profile.held
            ? assessFirst('request')
            : (competencyId) => request.onOpen([{ candidateId, name: profile.name, competencyId }])
          : null,
        requestSkill: profile.canRequestEvidence
          ? profile.held
            ? assessFirst('request')
            : (skillId) => request.onOpen([{ candidateId, name: profile.name, skillId }])
          : null,
        // One unreadable CV link's item (AIV-P1-500): the same preview, asking for the work behind that link.
        requestLink: profile.canRequestEvidence
          ? profile.held
            ? assessFirst('request')
            : (linkSourceId) => request.onOpen([{ candidateId, name: profile.name, linkSourceId }])
          : null,
      }}
      planNext={next.nextRound && <PlanNextRound offer={next.nextRound} view={planNext} variant="primary" />}
      removal={
        next.canRemove &&
        row &&
        removalTarget && (
          <ProfileRemoval
            row={row}
            name={profile.name ?? t('unnamed')}
            view={removal}
            onRemove={() => {
              // One preview at a time: one Confirm in the view.
              choose.onCancel();
              pack.onCancel();
              removal.onOpen([removalTarget]);
            }}
            onRestore={() => void removal.onRestore(removalTarget)}
          />
        )
      }
      banner={
        <>
          <PlanNextOutcomeLine view={planNext} jobId={jobId} />
          <ChooseOutcome view={choose} />
          <ChooseForInterview view={choose} />
          <SuccessBanner>
            {pack.done && (
              <>
                {t('pack.done', { count: pack.done.added, name: pack.done.name })}{' '}
                {/* packHref builds the path from opaque ids, which typed routes cannot check. */}
                <Link href={packHref(jobId, pack.done.packId) as Route} className="underline underline-offset-3">
                  {t('pack.open')}
                </Link>
              </>
            )}
          </SuccessBanner>
          <AddToPack view={pack} />
          <AssessPreview view={reassess} />
          <AssessPreview
            view={assess}
            // AIV-P2-163: someone held may still get the recruiter's own questions and practical facts.
            askOwn={() => {
              assess.onCancel();
              void request.onOpen([{ candidateId, name: profile.name, questionsOnly: true }]);
            }}
          />
          {requestStatus?.state && !(requestStatus.state === 'draft' && request.status === 'sent') && (
            <RequestStatusLine
              state={requestStatus.state}
              failure={requestStatus.notDelivered}
              readOnly={requestStatus.readOnly}
              onNewLink={
                requestStatus.reissuable ? () => request.onOpen([{ candidateId, name: profile.name }]) : undefined
              }
            />
          )}
          <EvidenceRequestPreview view={request} />
          <ArchiveDialog view={archive} />
          {next.canRemove && row && <RemoveFromJob view={removal} />}
        </>
      }
    >
      {children}
    </CandidateProfile>
  );
}
