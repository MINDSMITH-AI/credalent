'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { approvesAs, ProtectedLine } from '@credalent/jobs';
import { JobSaved } from '@/features/job-new/components/JobSaved.tsx';
import { useJobSavedNotice } from '@/features/job-new/hooks/useJobSavedNotice.ts';
import { Agent } from '@credalent/ui';
import { useAskAssistant } from '@/features/assistant';
import { Rubric } from '@/features/rubric/components/Rubric.tsx';
import { CodeReadingSwitch } from '@/features/rubric/components/CodeReadingSwitch.tsx';
import { RubricDecision, RubricDecisionActions } from '@/features/rubric/components/RubricDecision.tsx';
import { approverView, decisionPanel, type ApprovalListing, type RubricView } from '@/features/rubric/domain/rubric.ts';
import { useCodeReadingController } from '@/features/rubric/hooks/useCodeReadingController.ts';
import { useRubricDecisionController } from '@/features/rubric/hooks/useRubricDecisionController.ts';
import { useRubricEditController } from '@/features/rubric/hooks/useRubricEditController.ts';
import { useSkillUpgradeController } from '@/features/rubric/hooks/useSkillUpgradeController.ts';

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
  /** Sending is on here (OUTBOUND); off in the pilot, where no send button shows (AIV-P1-165). */
  outbound: boolean;
  /** The code reading switch (AIV-P1-194); null where no competency has code anchors. */
  codeReading?: { on: boolean } | null;
  /** Add a job just saved this job and moved here (AIV-P1-481). */
  saved: boolean;
  /** Title and description lines that ask for a protected trait, quoted in the approval preview (AIV-P1-773). */
  flagged: Pick<ProtectedLine, 'line' | 'asks'>[];
  /** What approving does to the job's place on the public Jobs page, said in the preview (AIV-P1-781). */
  listing: ApprovalListing;
  /** An agency client's job. */
  forClient: boolean;
};

/**
 * The rubric with edit mode for admins and recruiters (AIV-P1-013), and the approval panel (AIV-P1-014): an admin or
 * recruiter approves the open version, a draft directly (ADR-014); the job's hiring owner reads and decides the version
 * sent to them. Where sending is off,
 * nothing here sends: the recruiter approves alone (AIV-P1-165).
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
  outbound,
  saved,
  codeReading,
  flagged,
  listing,
  forClient,
}: Props) {
  const justSaved = useJobSavedNotice(saved);
  const editor = useRubricEditController(jobId, rubric.edit, rubric.skillOptions);
  const skillUpgrade = useSkillUpgradeController(jobId, rubric.upgrade);
  const code = useCodeReadingController(jobId, codeReading?.on ?? false);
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
  const view = approverView(rubric, link);
  return (
    <>
      {/* It calls the guide a draft to approve, so it goes once a version is approved (AIV-P1-775). */}
      {justSaved && !rubric.history.some((v) => v.status === 'approved') && <JobSaved />}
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
            <RubricDecisionActions
              review={review}
              decision={decision}
              canReturn={canReturn}
              canSend={canSend}
              flagged={flagged}
              listing={listing}
              canKeepOff={canEdit}
              forClient={forClient}
            />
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
      />
      {canEdit && codeReading && <CodeReadingSwitch view={code} />}
    </>
  );
}
