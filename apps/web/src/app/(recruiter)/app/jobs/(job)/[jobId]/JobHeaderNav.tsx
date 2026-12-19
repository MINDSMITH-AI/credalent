'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { ApplicationLinksView } from '@/features/application-links';
import { AddApplicantsDialog, useAddApplicantsController } from '@/features/add-applicants';
import { ApplyLinkPopover } from '@/features/job-header/components/ApplyLinkPopover.tsx';
import { ChangeHiringOwner } from '@/features/job-header/components/ChangeHiringOwner.tsx';
import { CloseJob } from '@/features/job-header/components/CloseJob.tsx';
import { EditJobDetails } from '@/features/job-header/components/EditJobDetails.tsx';
import { AddCvsButton, JobHeader } from '@/features/job-header/components/JobHeader.tsx';
import { listingOf } from '@/features/job-header/domain/applyLink.ts';
import { type InvitedOwner, type JobHeaderView } from '@/features/job-header/domain/jobHeader.ts';
import { useApplyLinkController } from '@/features/job-header/hooks/useApplyLinkController.ts';
import { useChangeOwnerController } from '@/features/job-header/hooks/useChangeOwnerController.ts';
import { useCloseJobController } from '@/features/job-header/hooks/useCloseJobController.ts';
import { factsToValues } from '@/features/job-new/domain/jobFacts.ts';
import { useEditDetailsController } from '@/features/job-header/hooks/useEditDetailsController.ts';
import { useCurrentJobPage, useOnDescriptionPage } from '@/features/job-header/hooks/useCurrentJobPage.ts';

/** `hired`: a hire is recorded on the job, which the close confirm's default reason says (AIV-P1-290). */
export function JobHeaderNav({
  view,
  canImport,
  applyLinks,
  hired,
  invitedOwner,
}: {
  view: JobHeaderView;
  canImport: boolean;
  /** The job's public apply addresses; null while pilot mode keeps the candidate site closed (AIV-P1-551). */
  applyLinks: ApplicationLinksView | null;
  hired: boolean;
  invitedOwner: InvitedOwner | null;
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
  // A closed job takes nothing new (AIV-P1-478): no CVs, no invitations, no edits until it is reopened.
  const open = !view.closed;
  const addCvs = useAddApplicantsController(view.jobId);
  const close = useCloseJobController(
    view.jobId,
    view.closed,
    t(view.closed ? 'reopen.defaultReason' : hired ? 'close.defaultReasonHired' : 'close.defaultReason', { job }),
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
    ...factsToValues(view.facts),
  };
  const details = useEditDetailsController(view.jobId, saved);
  const applyLink = useApplyLinkController(view.jobId, saved, view.hidden, applyLinks?.direct ?? null);
  const current = useCurrentJobPage();
  const onDescription = useOnDescriptionPage();
  const changeOwner = view.ownerChange && (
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
      onDescription={onDescription}
      {...(open && { onEditDescription: () => details.onOpenChange(true) })}
      invitedOwner={invitedOwner?.name ?? null}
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
            {open && <EditJobDetails view={details} jobId={view.jobId} published={view.published} />}
            <CloseJob view={close} reopen={view.closed} />
          </>
        )
      }
      addCvs={canImport && open && <AddApplicantsDialog {...addCvs} jobTitle={view.title} trigger={<AddCvsButton />} />}
      ownerAction={changeOwner}
    />
  );
}
