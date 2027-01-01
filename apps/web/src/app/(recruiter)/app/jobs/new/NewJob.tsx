'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { CatalogueContent } from '@credalent/jobs';
import { PageLayout } from '@credalent/ui';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { CompetencyDraft } from '@/features/job-new/components/CompetencyDraft.tsx';
import { DescriptionMap } from '@/features/job-new/components/DescriptionMap.tsx';
import { DraftSummary } from '@/features/job-new/components/DraftSummary.tsx';
import { NewJobForm } from '@/features/job-new/components/NewJobForm.tsx';
import { useCompetencyDraftController } from '@/features/job-new/hooks/useCompetencyDraftController.ts';
import { useNewJobController } from '@/features/job-new/hooks/useNewJobController.ts';
import type { SkillOption } from '@/features/job-new/domain/draft.ts';
import { useUnsavedJobController } from '@/features/job-new/hooks/useUnsavedJobController.ts';

type Props = Pick<
  ComponentProps<typeof NewJobForm>,
  'labels' | 'jobTypes' | 'seniority' | 'hiringOwners' | 'clients'
> & {
  defaultJobType: string;
  catalogue: CatalogueContent;
  breadcrumb: ReactNode;
  title: string;
  earlierJobs: ComponentProps<typeof CompetencyDraft>['earlierJobs'];
  /** The workspace's role templates (AIV-P1-559); empty when it has none. */
  templates: ComponentProps<typeof CompetencyDraft>['templates'];
  /** The workspace and user the half-made job is kept for in this tab (AIV-P1-481). */
  draftScope: string;
  /** The catalogue's skills "Add a skill" suggests (AIV-P1-670). */
  skillOptions: SkillOption[];
};

/** Add a job. "Start again" remounts it empty (AIV-P1-481); a save moves to the job's scoring guide. */
export function NewJob(props: Props) {
  const [round, setRound] = useState(0);
  return <AddJob key={round} {...props} onReset={() => setRound((n) => n + 1)} />;
}

function AddJob({
  defaultJobType,
  catalogue,
  earlierJobs,
  templates,
  breadcrumb,
  title,
  draftScope,
  skillOptions,
  onReset,
  ...props
}: Props & { onReset: () => void }) {
  const job = useNewJobController(defaultJobType, catalogue, draftScope);
  const {
    result,
    onDraft,
    onSaving,
    onUseStarters,
    rubric,
    skills,
    replacing,
    onConfirmRedraft,
    onCancelRedraft,
    kept,
    restore,
    description,
    ...draft
  } = useCompetencyDraftController(catalogue, skillOptions, job.onDraftResult);
  const unsaved = useUnsavedJobController({
    scope: draftScope,
    unsaved: (job.dirty || draft.rows.length > 0) && !job.state.saved,
    values: job.values,
    kept,
    restoreValues: job.restore,
    restoreRows: restore,
    onReset,
  });
  const t = useTranslations();
  return (
    <PageLayout breadcrumb={breadcrumb} title={title} description={t('jobNew.pageDescription')}>
      <NewJobForm
        {...props}
        {...job}
        // Saved: the page is on its way to the job's scoring guide, so Save stays off.
        pending={job.pending || job.state.saved}
        fileMessage={job.fileStatus && t(`jobNew.file.${job.fileStatus}`)}
        detailsNotice={job.detailsUnavailable ? t('jobNew.file.detailsUnavailable') : null}
        errors={job.fieldErrors(
          result.status === 'invalid'
            ? result.errors
            : result.status === 'needsJobType'
              ? { jobType: true }
              : undefined,
        )}
        // A new draft collapses the job fields again (AIV-P1-165).
        onDraft={(values) => {
          if (!job.checkDescription(values)) return;
          job.onDetailsOpenChange(false);
          onDraft(values);
        }}
        replacing={replacing}
        onConfirmRedraft={onConfirmRedraft}
        onCancelRedraft={onCancelRedraft}
        onSaving={onSaving}
        rubric={rubric}
        skills={skills.json}
        drafting={draft.drafting}
        drafted={draft.rows.length > 0}
        draftHelp={t('jobNew.extractHelp')}
        draftFailure={result.status === 'failed' || result.status === 'budget' ? t(`jobDraft.${result.status}`) : null}
        restored={unsaved.restored}
        onStartAgain={unsaved.onStartAgain}
        onSaveDraft={unsaved.onSaveDraft}
        draftSaved={unsaved.draftSaved}
        draftNotKept={unsaved.draftNotKept}
        closeDay={job.values.applicationsCloseOn}
        leaving={unsaved.leaving}
        onStay={unsaved.onStay}
        onLeave={unsaved.onLeave}
        // Only with something to draw: a copy, a template or a failed draft has no column of its own.
        descriptionMap={
          (draft.reading ||
            (result.status === 'drafted' &&
              Boolean(description.text || result.leftOutNonSkill || result.guardNotes.length))) && (
            <DescriptionMap
              loading={draft.reading}
              text={description.text}
              citations={description.citations}
              numbers={description.numbers}
              names={Object.fromEntries(draft.rows.filter((row) => !row.removed).map((row) => [row.id, row.name]))}
              leftOut={result.status === 'drafted' ? result : null}
              selected={draft.openId}
              gaps={draft.summary.missing}
              onSelect={draft.onSelect}
            />
          )
        }
        summary={<DraftSummary summary={draft.summary} openId={draft.openId} onSelect={draft.onSelect} />}
        draftSection={
          <>
            <CompetencyDraft
              {...draft}
              description={description}
              result={result}
              earlierJobs={earlierJobs}
              templates={templates}
              title={job.title}
              evidence={props.jobTypes.find((type) => type.value === job.jobType)?.evidence ?? null}
              onUseStarters={() => onUseStarters(job.jobType)}
              skills={skills}
              skillNames={skillOptions.map((skill) => skill.name)}
            />
          </>
        }
      />
    </PageLayout>
  );
}
