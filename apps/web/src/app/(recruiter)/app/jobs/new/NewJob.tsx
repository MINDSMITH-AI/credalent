'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { CatalogueContent } from '@credalent/jobs';
import { Button, PageHeader } from '@credalent/ui';
import type { ComponentProps, ReactNode } from 'react';
import { CompetencyDraft } from '@/features/job-new/components/CompetencyDraft.tsx';
import { JobSaved } from '@/features/job-new/components/JobSaved.tsx';
import { NewJobForm } from '@/features/job-new/components/NewJobForm.tsx';
import { FORM_ID, SAVE_ID } from '@/features/job-new/domain/jobNew.ts';
import { useCompetencyDraftController } from '@/features/job-new/hooks/useCompetencyDraftController.ts';
import { useNewJobController } from '@/features/job-new/hooks/useNewJobController.ts';
import { useSendRubricController } from '@/features/job-new/hooks/useSendRubricController.ts';
import { useAskAssistant } from '@/features/assistant';
import { InviteOwnerDialog, useInviteOwnerController } from '@/features/members';

type Props = Pick<ComponentProps<typeof NewJobForm>, 'labels' | 'jobTypes' | 'hiringOwners' | 'clients'> & {
  defaultJobType: string;
  catalogue: CatalogueContent;
  canSend: boolean;
  breadcrumb: ReactNode;
  titles: { form: string; saved: string };
  earlierJobs: ComponentProps<typeof CompetencyDraft>['earlierJobs'];
};

export function NewJob({ defaultJobType, catalogue, canSend, earlierJobs, breadcrumb, titles, ...props }: Props) {
  const job = useNewJobController(defaultJobType, catalogue);
  const { result, onDraft, onSaving, onUseStarters, rubric, replacing, onConfirmRedraft, onCancelRedraft, ...draft } =
    useCompetencyDraftController(catalogue);
  const drafted = draft.rows.length > 0;
  const send = useSendRubricController(job.state.rubricVersionId);
  const t = useTranslations();
  const onAsk = useAskAssistant();
  const invite = useInviteOwnerController(job.state.jobId ?? '', t('members.owner.defaultReason'));
  // The page heading follows the state: "Add a job", then "Job saved" (AIV-P1-165).
  if (job.state.saved)
    return (
      <>
        <PageHeader breadcrumb={breadcrumb} title={titles.saved} />
        <JobSaved
          {...send}
          jobId={job.state.jobId}
          canSend={canSend}
          // Saved with no hiring owner: invite one for this job (AIV-P1-280); email off, a link to copy (AIV-P1-205).
          invite={
            !job.state.values.hiringOwnerUserId && (
              <InviteOwnerDialog
                view={invite}
                jobTitle={job.title}
                outbound={canSend}
                trigger={<Button variant="secondary">{t('jobNew.inviteHiringOwner')}</Button>}
              />
            )
          }
        />
      </>
    );
  const form = (
    <NewJobForm
      {...props}
      onAsk={onAsk}
      {...job}
      errors={result.status === 'invalid' ? result.errors : job.state.errors}
      // A new draft collapses the job fields again (AIV-P1-165).
      onDraft={(values) => {
        job.onDetailsOpenChange(false);
        onDraft(values);
      }}
      replacing={replacing}
      onConfirmRedraft={onConfirmRedraft}
      onCancelRedraft={onCancelRedraft}
      onSaving={onSaving}
      rubric={rubric}
      drafting={draft.drafting}
      drafted={drafted}
      draftHelp={job.title.trim() ? t('jobDraft.before', { title: job.title.trim() }) : t('jobDraft.beforeUntitled')}
      draftSection={
        <CompetencyDraft
          {...draft}
          result={result}
          earlierJobs={earlierJobs}
          title={job.title}
          evidence={props.jobTypes.find((type) => type.value === job.jobType)?.evidence ?? null}
          onUseStarters={() => onUseStarters(job.jobType)}
        />
      }
    />
  );
  return (
    <>
      <PageHeader
        breadcrumb={breadcrumb}
        title={titles.form}
        description={t('jobNew.intro')}
        actions={
          <>
            {(job.dirty || drafted) && <Button onClick={job.onCancel}>{props.labels.cancel}</Button>}
            {/* Only once there is a draft to save (AIV-P1-165): until then "Draft competencies" is the one primary. */}
            {drafted && (
              // Not a submit button: it precedes the form in the page, so as one it would be the form's default button and
              // Enter in a field would save. It asks the form to submit through its own, later save button.
              <Button
                variant="primary"
                disabled={job.pending}
                onClick={() => {
                  const formElement = document.getElementById(FORM_ID);
                  const save = document.getElementById(SAVE_ID);
                  if (formElement instanceof HTMLFormElement && save instanceof HTMLButtonElement)
                    formElement.requestSubmit(save);
                }}
              >
                {job.pending ? props.labels.submitting : props.labels.save}
              </Button>
            )}
          </>
        }
      />
      {form}
    </>
  );
}
