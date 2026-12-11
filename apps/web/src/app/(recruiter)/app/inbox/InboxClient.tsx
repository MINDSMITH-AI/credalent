'use client';

import { Inbox } from '@/features/inbox/components/Inbox.tsx';
import type { InboxData } from '@/features/inbox/domain/inbox.ts';
import { useInboxBulkController } from '@/features/inbox/hooks/useInboxBulkController.ts';
import { useFirstPassController } from '@/features/inbox/hooks/useFirstPassController.ts';
import { useInboxController } from '@/features/inbox/hooks/useInboxController.ts';
import { RemoveFromJob, useRemoveFromJobController } from '@/features/remove-from-job';

export function InboxClient({ data }: { data: InboxData }) {
  const view = useInboxController(data);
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
