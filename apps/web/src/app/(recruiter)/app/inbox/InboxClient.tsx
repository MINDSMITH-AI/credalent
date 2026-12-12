'use client';

import type { FollowUpPolicy } from '@credalent/evidence';
import { useRouter } from 'next/navigation';
import { EvidenceRequestPreview } from '@/features/evidence-requests/components/EvidenceRequestPreview.tsx';
import { useEvidenceRequestController } from '@/features/evidence-requests/hooks/useEvidenceRequestController.ts';
import { Inbox } from '@/features/inbox/components/Inbox.tsx';
import type { InboxData } from '@/features/inbox/domain/inbox.ts';
import { useInboxBulkController } from '@/features/inbox/hooks/useInboxBulkController.ts';
import { useFirstPassController } from '@/features/inbox/hooks/useFirstPassController.ts';
import { useInboxController } from '@/features/inbox/hooks/useInboxController.ts';
import { RemoveFromJob, useRemoveFromJobController } from '@/features/remove-from-job';

export function InboxClient({
  data,
  canSendEvidence,
  followUpPolicy,
}: {
  data: InboxData;
  /** Whether sending is on here (OUTBOUND, AIV-P1-165): off, the request is created and its link copied. */
  canSendEvidence: boolean;
  followUpPolicy: FollowUpPolicy;
}) {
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
  // A new view clears the selection, so a preview never moves someone the view does not show (BulkActionBar contract).
  const onViewChange = (next: string) => {
    bulk.clearSelection();
    removal.onCancel();
    view.onViewChange(next);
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
  return (
    <Inbox
      view={{ ...view, onViewChange }}
      bulk={{
        ...bulk,
        onPreview: (to, personIds) => {
          removal.onCancel();
          bulk.onPreview(to, personIds);
        },
        onRemove,
      }}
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
  );
}
