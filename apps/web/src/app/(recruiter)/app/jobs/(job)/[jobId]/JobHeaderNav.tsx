'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Tooltip } from '@credalent/ui';
import { Download } from 'lucide-react';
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
import { useEditDetailsController } from '@/features/job-header/hooks/useEditDetailsController.ts';
import { useCurrentJobPage, useOnDescriptionPage } from '@/features/job-header/hooks/useCurrentJobPage.ts';
import { InviteOwnerDialog, useInviteOwnerController } from '@/features/members';

/** `hired`: a hire is recorded on the job, which the close confirm's default reason says (AIV-P1-290). */
export function JobHeaderNav({
  view,
  canImport,
  applyLinks,
  hired,
  invitedOwner,
  outbound,
}: {
  view: JobHeaderView;
  canImport: boolean;
  /** The job's public apply addresses; null while pilot mode keeps the candidate site closed (AIV-P1-551). */
  applyLinks: ApplicationLinksView | null;
  hired: boolean;
  invitedOwner: InvitedOwner | null;
  outbound: boolean;
}) {
  const t = useTranslations('jobHeader');
  const tInvite = useTranslations('members.owner');
  const job = view.title;
  const ownerChange = view.ownerChange ?? { currentUserId: null, options: [] };
  // Each confirm's reason starts from an editable default naming the action (AIV-P1-290); the person still confirms.
  const owner = useChangeOwnerController(
    view.jobId,
    ownerChange,
    t(view.hiringOwner === null ? 'owner.defaultReasonAssign' : 'owner.defaultReason', { job }),
  );
  const invite = useInviteOwnerController(view.jobId, tInvite('defaultReason'));
  // A job with a hiring owner changes it with "Change hiring owner" (admins, AIV-P1-097) instead.
  // A closed job takes nothing new (AIV-P1-478): no CVs, no invitations, no edits until it is reopened.
  const open = !view.closed;
  const inviting = canImport && open && view.hiringOwner === null;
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
            {/* Deviation (AIV-P2-133): no artboard draws it; it is the pilot gate's evidence (#148). Not a Next Link: a
                prefetch would write an export to the audit log. */}
            <Tooltip content={t('exportAudit')}>
              <a
                href={`/app/jobs/${view.jobId}/audit/export`}
                aria-label={t('exportAudit')}
                className={buttonClassName('secondary', 'iconOnly')}
              >
                <Download aria-hidden="true" className="size-4" />
              </a>
            </Tooltip>
          </>
        )
      }
      addCvs={canImport && open && <AddApplicantsDialog {...addCvs} jobTitle={view.title} trigger={<AddCvsButton />} />}
      ownerAction={
        inviting ? (
          <span className="inline-flex flex-wrap items-baseline gap-2">
            {changeOwner}
            {/* Admins and recruiters invite a hiring owner for a job with none (`job.invite`, AIV-P1-280). */}
            <InviteOwnerDialog
              view={invite}
              jobTitle={view.title}
              outbound={outbound}
              copyAgainId={invitedOwner?.copyAgain ? invitedOwner.invitationId : null}
              trigger={<Button variant="secondary">{t('owner.inviteNew')}</Button>}
            />
          </span>
        ) : (
          // As before AIV-P1-280: a job with an owner keeps the header's layout.
          changeOwner
        )
      }
    />
  );
}
