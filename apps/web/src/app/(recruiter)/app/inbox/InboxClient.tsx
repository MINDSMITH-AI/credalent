'use client';

import type { FollowUpPolicy } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { PageHeader } from '@credalent/ui';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { useAskAssistant } from '@/features/assistant';
import { AddCvsChooser } from '@/features/desk/components/AddCvsChooser.tsx';
import { EvidenceRequestPreview } from '@/features/evidence-requests/components/EvidenceRequestPreview.tsx';
import { useEvidenceRequestController } from '@/features/evidence-requests/hooks/useEvidenceRequestController.ts';
import { Inbox } from '@/features/inbox/components/Inbox.tsx';
import { AssessAll } from '@/features/inbox/components/InboxBulk.tsx';
import type { InboxData } from '@/features/inbox/domain/inbox.ts';
import { useInboxBulkController } from '@/features/inbox/hooks/useInboxBulkController.ts';
import { useFirstPassController } from '@/features/inbox/hooks/useFirstPassController.ts';
import { useInboxController } from '@/features/inbox/hooks/useInboxController.ts';
import { RemoveFromJob, useRemoveFromJobController } from '@/features/remove-from-job';

export function InboxClient({
  data,
  canSendEvidence,
  followUpPolicy,
  actions,
}: {
  data: InboxData;
  /** Whether sending is on here (OUTBOUND, AIV-P1-165): off, the request is created and its link copied. */
  canSendEvidence: boolean;
  followUpPolicy: FollowUpPolicy;
  /** The page's links (Add CVs, Talent pool), made on the server. */
  actions: ReactNode;
}) {
  const t = useTranslations('inbox');
  // Null for members who may not ask: no assistant strip then.
  const onAsk = useAskAssistant();
  const view = useInboxController(data);
  // AIV-P1-466: the row's "Request evidence" opens the shared preview here, for the row's person and job.
  const router = useRouter();
  // After a send the page re-reads, so the row no longer offers "Request evidence".
  const request = useEvidenceRequestController({
    jobId: '',
    jobTitle: '',
    canSend: canSendEvidence,
    policy: followUpPolicy,
    onSent: router.refresh,
  });
  const bulk = useInboxBulkController(data.rows);
  const firstPass = useFirstPassController(data.rows);
  const removal = useRemoveFromJobController();
  // "Add CVs from this chat": CVs are added to a job, so it asks which; that job's Add CVs previews and confirms.
  const [choosing, setChoosing] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const jobs = data.jobs ?? [];
  // A new view clears the selection, so a preview never moves someone the view does not show (BulkActionBar contract).
  const onViewChange = (next: string) => {
    bulk.clearSelection();
    removal.onCancel();
    view.onViewChange(next);
  };
  // A new source filter hides rows too: same rule as a new view (AIV-P3-018).
  const onSourceChange = (next: string) => {
    bulk.clearSelection();
    removal.onCancel();
    view.onSourceChange(next);
  };
  // AIV-P1-465: the application on the job each selected row shows. One preview at a time: one Confirm in the view.
  const onRemove = (personIds: readonly string[]) => {
    bulk.onCancel();
    removal.onOpen(
      data.rows
        .filter((row) => personIds.includes(row.personId))
        .map((row) => ({
          applicationId: row.applicationId,
          candidateId: row.personId,
          jobId: row.jobId,
          jobTitle: row.jobTitle,
          name: row.name,
        })),
    );
  };
  const bulkView = {
    ...bulk,
    onPreview: (to: Parameters<typeof bulk.onPreview>[0], personIds: readonly string[]) => {
      removal.onCancel();
      bulk.onPreview(to, personIds);
    },
    onRemove,
  };
  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description', { count: data.rows.length })}
        actions={
          <>
            {actions}
            <AssessAll rows={view.allRows} bulk={bulkView} primary={firstPass.people.length === 0} />
          </>
        }
      />
      <Inbox
        view={{ ...view, onViewChange, onSourceChange }}
        bulk={bulkView}
        onAsk={onAsk}
        onAddCvs={
          jobs.length > 0
            ? () => {
                opener.current = document.activeElement as HTMLElement | null;
                setChoosing(true);
              }
            : undefined
        }
        firstPass={firstPass}
        request={{
          onOpen: (row) => {
            bulk.onCancel();
            removal.onCancel();
            void request.onOpen([{ candidateId: row.personId, name: row.name }], {
              jobId: row.jobId,
              jobTitle: row.jobTitle,
            });
          },
          preview: <EvidenceRequestPreview view={request} />,
        }}
        removePreview={
          <RemoveFromJob
            view={{
              ...removal,
              async onConfirm() {
                await removal.onConfirm();
                // Or the next bulk action would start from the people just removed (AGENTS.md 1.5).
                bulk.clearSelection();
              },
            }}
          />
        }
      />
      <AddCvsChooser
        jobs={jobs}
        open={choosing}
        onOpenChange={setChoosing}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener.current?.focus();
        }}
      />
    </>
  );
}
