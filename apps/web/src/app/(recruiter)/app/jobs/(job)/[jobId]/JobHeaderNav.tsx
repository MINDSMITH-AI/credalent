'use client';

import { useTranslations } from '@credalent/i18n/react';
import { listedLines } from '@credalent/jobs';
import { useSearchParams } from 'next/navigation';
import type { ApplicationLinksView } from '@/features/application-links';
import { AddApplicantsDialog, useAddApplicantsController } from '@/features/add-applicants';
import { ApplyLinkPopover } from '@/features/job-header/components/ApplyLinkPopover.tsx';
import { ChangeHiringOwner } from '@/features/job-header/components/ChangeHiringOwner.tsx';
import { CloseJob } from '@/features/job-header/components/CloseJob.tsx';
import { EditJobDetails } from '@/features/job-header/components/EditJobDetails.tsx';
import { AddCvsButton, JobHeader } from '@/features/job-header/components/JobHeader.tsx';
import { JobSwitcher } from '@/features/job-header/components/JobSwitcher.tsx';
import { listingOf } from '@/features/job-header/domain/applyLink.ts';
import { type InvitedOwner, type JobHeaderView } from '@/features/job-header/domain/jobHeader.ts';
import { scorecardLost } from '@/features/job-header/domain/scorecardLost.ts';
import { lockedStep, type SwitchJob } from '@/features/job-header/domain/switcher.ts';
import { useApplyLinkController } from '@/features/job-header/hooks/useApplyLinkController.ts';
import { useChangeOwnerController } from '@/features/job-header/hooks/useChangeOwnerController.ts';
import { useCloseJobController } from '@/features/job-header/hooks/useCloseJobController.ts';
import { useCurrentJobPage, useOnDescriptionPage } from '@/features/job-header/hooks/useCurrentJobPage.ts';
import { useEditDetailsController } from '@/features/job-header/hooks/useEditDetailsController.ts';
import { useJobSwitcherController } from '@/features/job-header/hooks/useJobSwitcherController.ts';
import { factsToValues } from '@/features/job-new/domain/jobFacts.ts';

/** `hired`: a hire is recorded on the job, which the close confirm's default reason says (AIV-P1-290). */
export function JobHeaderNav({
  view,
  canImport,
  applyLinks,
  hired,
  invitedOwner,
  switcherJobs,
}: {
  view: JobHeaderView;
  canImport: boolean;
  /** The job's public apply addresses; null while pilot mode keeps the candidate site closed (AIV-P1-551). */
  applyLinks: ApplicationLinksView | null;
  hired: boolean;
  invitedOwner: InvitedOwner | null;
  /** The jobs the member may switch to, this one included (AIV-P1-712). */
  switcherJobs: SwitchJob[];
}) {
  const t = useTranslations('jobHeader');
  const job = view.title;
  const ownerChange = view.ownerChange ?? { currentUserId: null, options: [] };
  // Each confirm's reason starts from an editable default naming the action (AIV-P1-290); the person still confirms.
  const owner = useChangeOwnerController(
    view.jobId,
    ownerChange,
    t(view.hiringOwner === null ? 'owner.defaultReasonAssign' : 'owner.defaultReason', { job }),
  );
  // A closed job takes nothing new (AIV-P1-478): no CVs, no invitations, no edits, no new hiring owner (AIV-P1-725) until
  // it is reopened.
  const open = !view.closed;
  const addCvs = useAddApplicantsController(view.jobId);
  const close = useCloseJobController(
    view.jobId,
    view.closed,
    t(view.closed ? 'reopen.defaultReason' : hired ? 'close.defaultReasonHired' : 'close.defaultReason', { job }),
    // A close day already past is asked for again, so it starts empty (AIV-P1-725).
    view.applications?.state === 'closed' ? '' : (view.applicationsCloseOn ?? ''),
  );
  const saved = {
    title: view.title,
    description: view.description,
    location: view.location ?? '',
    deadlineOn: view.nextDeadline?.on ?? '',
    deadlineKind: view.nextDeadline?.kind ?? 'shortlist',
    applicationsOpenOn: view.applicationsOpenOn ?? '',
    applicationsCloseOn: view.applicationsCloseOn ?? '',
    seniorityTrack: view.seniority?.track ?? '',
    seniorityLevel: view.seniority?.level ?? '',
    team: view.team ?? '',
    workPattern: view.workPattern ?? '',
    ...factsToValues(view.facts),
  };
  const details = useEditDetailsController(view.jobId, saved);
  const applyLink = useApplyLinkController(view.jobId, saved, view.hidden, applyLinks?.direct ?? null);
  const current = useCurrentJobPage();
  const onDescription = useOnDescriptionPage();
  const switcher = useJobSwitcherController(view.jobId, switcherJobs);
  // A switch that fell back says why once; only for a job whose guide is really not approved, whatever the address says.
  const params = useSearchParams();
  const locked = lockedStep(params.get('locked'));
  const changeOwner = open && view.ownerChange && (
    <ChangeHiringOwner
      view={owner}
      options={view.ownerChange.options}
      hasOwner={view.hiringOwner !== null}
      jobTitle={view.title}
    />
  );
  return (
    <JobHeader
      view={view}
      current={current}
      changesLost={scorecardLost(params)}
      onDescription={onDescription}
      {...(open && { onEditDescription: () => details.onOpenChange(true) })}
      invitedOwner={invitedOwner?.name ?? null}
      switcher={switcherJobs.length > 0 && <JobSwitcher view={switcher} jobId={view.jobId} />}
      notice={locked && !view.rubric.approved ? t('switch.locked', { step: t(`stages.${locked}`) }) : null}
      // Adding CVs, editing, closing and exporting are all for admins and recruiters (`candidate.create`,
      // `job.edit_details`, `job.change_stage`, `audit.export`); each checks its own again on the server.
      jobActions={
        canImport && (
          <>
            <ApplyLinkPopover
              view={applyLink}
              url={applyLinks?.direct ?? null}
              closed={view.closed}
              listing={listingOf({
                ...view.rubric,
                published: view.published,
                hidden: view.hidden,
                client: view.client,
              })}
            />
            {open && (
              <EditJobDetails
                view={details}
                jobId={view.jobId}
                published={view.published}
                // A listed job's edit is public as soon as it is saved (AIV-P1-773): the lines as she types them.
                flagged={
                  view.published
                    ? listedLines(details.values.title, details.values.description, view.client !== null)
                    : []
                }
              />
            )}
            <CloseJob
              view={close}
              reopen={view.closed}
              jobId={view.jobId}
              // As the jobs module lists a reopened job again (AIV-P1-668): never one hidden, and one with a client only if
              // its text does not name them.
              publicAgain={
                applyLinks &&
                (!view.rubric.approved ? 'needsGuide' : view.hidden ? 'hidden' : view.client ? 'client' : 'listed')
              }
            />
          </>
        )
      }
      addCvs={canImport && open && <AddApplicantsDialog {...addCvs} jobTitle={view.title} trigger={<AddCvsButton />} />}
      ownerAction={changeOwner}
    />
  );
}
