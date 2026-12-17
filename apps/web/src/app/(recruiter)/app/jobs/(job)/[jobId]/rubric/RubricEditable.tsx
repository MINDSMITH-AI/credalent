'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { approvesAs } from '@credalent/jobs';
import { JobSaved } from '@/features/job-new/components/JobSaved.tsx';
import { useJobSavedNotice } from '@/features/job-new/hooks/useJobSavedNotice.ts';
import { Agent } from '@credalent/ui';
import { useCopyLink } from '@/features/application-links';
import { useAskAssistant } from '@/features/assistant';
import { Rubric } from '@/features/rubric/components/Rubric.tsx';
import { RubricDecision, RubricDecisionActions } from '@/features/rubric/components/RubricDecision.tsx';
import { RubricPublish } from '@/features/rubric/components/RubricPublish.tsx';
import { approverView, decisionPanel, type PublicationView, type RubricView } from '@/features/rubric/domain/rubric.ts';
import { useRubricDecisionController } from '@/features/rubric/hooks/useRubricDecisionController.ts';
import { useRubricEditController } from '@/features/rubric/hooks/useRubricEditController.ts';
import { useSkillUpgradeController } from '@/features/rubric/hooks/useSkillUpgradeController.ts';
import { useRubricPublishController } from '@/features/rubric/hooks/useRubricPublishController.ts';

type Props = {
  jobId: string;
  /** Names the job in the approval's default reason (AIV-P1-290). */
  jobTitle: string;
  rubric: RubricView;
  hiringOwner: string | null;
  invitedOwner: string | null;
  canEdit: boolean;
  approver: ReturnType<typeof approvesAs>;
  link: { versionId: string; revision: number } | null;
  publication: PublicationView;
  /** Sending is on here (OUTBOUND); off in the pilot, where no send or publish button shows (AIV-P1-165). */
  outbound: boolean;
  /** Add a job just saved this job and moved here (AIV-P1-481). */
  saved: boolean;
};

/**
 * The rubric with edit mode for admins and recruiters (AIV-P1-013), and the approval panel (AIV-P1-014): an admin or
 * recruiter approves the open version, a draft directly (ADR-014); the job's hiring owner reads and decides the version
 * sent to them. Admins and recruiters also publish the job on the candidate site (AIV-P1-015). Where sending is off,
 * nothing here sends or publishes: the recruiter approves alone (AIV-P1-165).
 */
export function RubricEditable({
  jobId,
  jobTitle,
  rubric,
  hiringOwner,
  invitedOwner,
  canEdit,
  approver,
  link,
  publication,
  outbound,
  saved,
}: Props) {
  const justSaved = useJobSavedNotice(saved);
  const editor = useRubricEditController(jobId, rubric.edit, rubric.skillOptions);
  const skillUpgrade = useSkillUpgradeController(jobId, rubric.upgrade);
  const panel = decisionPanel(rubric, approver, canEdit, hiringOwner !== null);
  const { review, canReturn, withOwner } = panel;
  const canSend = panel.canSend && outbound;
  const t = useTranslations('rubric.decide');
  const tr = useTranslations('rubric');
  const titles = useTranslations('mcp.titles');
  const ta = useTranslations('assistant');
  // Null for members who may not ask: then no assistant strip is drawn.
  const ask = useAskAssistant();
  const decision = useRubricDecisionController(
    jobId,
    review,
    review && jobTitle ? t('defaultReason', { version: review.version, job: jobTitle }) : '',
  );
  const copyLink = useCopyLink();
  const publish = useRubricPublishController(jobId, publication.descriptor, {
    applicationsOpenOn: publication.applicationsOpenOn,
    applicationsCloseOn: publication.applicationsCloseOn,
  });
  const view = approverView(rubric, link);
  return (
    <>
      {justSaved && <JobSaved />}
      <Rubric
        // An editor keeps reading the version in force, as edit mode does (AIV-P1-013); the hiring owner reads what was sent.
        state={{ status: 'ready', rubric: approver && !canEdit ? view.rubric : rubric }}
        editor={canEdit ? (outbound ? editor : { ...editor, onSend: undefined }) : undefined}
        skillUpgrade={canEdit ? skillUpgrade : null}
        hiringOwner={hiringOwner}
        invitedOwner={invitedOwner}
        // One primary button per view: the decision's buttons step aside while the admin edits the rubric.
        actions={
          approver && !editor.editing && review && !decision.returning ? (
            <RubricDecisionActions review={review} decision={decision} canReturn={canReturn} canSend={canSend} />
          ) : undefined
        }
        // The assistant strip: its suggested question opens Ask Credalent with it (AIV-P1-508).
        agent={
          ask && !editor.editing ? (
            <Agent
              prompt={tr('agent.prompt')}
              suggestions={[{ id: 'weight', label: ta('suggestions.rubric.0') }]}
              onSelect={() => ask(ta('suggestions.rubric.0'))}
              actions={[titles('get_job')]}
            />
          ) : undefined
        }
        aside={
          <>
            {/* The approval panel steps aside while the admin edits the rubric, as its buttons do. */}
            {approver && !editor.editing && (review || decision.status !== 'idle') && (
              <RubricDecision
                review={review}
                decision={decision}
                outdatedLink={view.outdatedLink}
                canReturn={canReturn}
                withOwner={withOwner}
              />
            )}
          </>
        }
        asideEnd={
          <>
            {/* job.publish allows the same roles as rubric.edit; the jobs module checks it again. It steps aside while
              editing too, so the view keeps one primary button. Where sending is off it shows only to unpublish. */}
            {(outbound || publication.published) && canEdit && !editor.editing && (
              <RubricPublish publication={publication} publish={publish} copyLink={copyLink} />
            )}
          </>
        }
      />
    </>
  );
}
