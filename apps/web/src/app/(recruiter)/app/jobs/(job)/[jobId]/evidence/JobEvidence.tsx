'use client';

import type { FollowUpPolicy } from '@credalent/evidence';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthorshipChecks } from '@/features/evidence/components/AuthorshipChecks.tsx';
import { needsReview, type AuthorshipChecksData } from '@/features/evidence/domain/authorshipChecks.ts';
import { EvidenceRequestPreview } from '@/features/evidence-requests/components/EvidenceRequestPreview.tsx';
import { useEvidenceRequestController } from '@/features/evidence-requests/hooks/useEvidenceRequestController.ts';
import { EvidenceMatrix } from '@/features/job-evidence/components/EvidenceMatrix.tsx';
import { GapRequests } from '@/features/job-evidence/components/GapRequests.tsx';
import { nothingBacked, type JobEvidenceData } from '@/features/job-evidence/domain/jobEvidence.ts';
import { useEvidenceMatrixController } from '@/features/job-evidence/hooks/useEvidenceMatrixController.ts';
import { useGapRequestsController } from '@/features/job-evidence/hooks/useGapRequestsController.ts';
import { MAX_REQUEST } from '@/features/ranking/domain/selection.ts';

export function JobEvidence({
  authorship,
  canSendEvidence,
  followUpPolicy,
  ...data
}: Extract<JobEvidenceData, { status: 'ready' }> & {
  authorship: AuthorshipChecksData;
  canSendEvidence: boolean;
  followUpPolicy: FollowUpPolicy;
}) {
  const router = useRouter();
  const [checksOpen, setChecksOpen] = useState(false);
  // The warning chip opens a panel below the list: bring it on screen so the opened panel is not off-screen.
  useEffect(() => {
    if (checksOpen) document.getElementById('authorship-checks')?.scrollIntoView({ block: 'start' });
  }, [checksOpen]);
  const view = useEvidenceMatrixController(data);
  // "Request evidence from N" (AIV-P1-107): the ranking's and profile's own preview and send, never a second copy.
  const request = useEvidenceRequestController({
    jobId: data.jobId,
    jobTitle: data.jobTitle ?? '',
    canSend: canSendEvidence,
    policy: followUpPolicy,
    // The request column and the count re-read the sent requests.
    onSent: () => {
      view.onClearSelection();
      router.refresh();
    },
  });
  // The ticked rows not yet asked, on every page, in the list's order, as many as one preview takes (shortcut:
  // MAX_REQUEST, as the next step's, said under the title; the gap preview drafts for those with unmet must-haves).
  const target = view.selectedRows.slice(0, MAX_REQUEST);
  const canRequest = data.requests && data.jobTitle !== null;
  const open = (rows: typeof data.rows) =>
    void request.onOpen(rows.map((row) => ({ candidateId: row.personId, name: row.name })));
  // The gap preview's drafts (AIV-P2-119) open in the same send preview; only its Send sends.
  const gaps = useGapRequestsController(data.jobId, (candidates) => {
    router.refresh();
    void request.onOpen(candidates);
  });
  return (
    <>
      <EvidenceMatrix
        view={view}
        // The next step (AIV-P1-278): the first of those with nothing backed, as many as one preview takes. shortcut: at
        // most MAX_REQUEST at a time, as one send takes.
        gaps={canRequest ? <GapRequests view={gaps} disabled={!data.gaps} /> : undefined}
        onRequestUnbacked={canRequest ? () => open(nothingBacked(data.rows).slice(0, MAX_REQUEST)) : undefined}
        // The chosen candidate's "Request evidence" or "View draft": that candidate's own draft, in the same preview.
        onRequestRow={canRequest ? (row) => open([row]) : undefined}
        // The warning chip opens the authorship checks below (AIV-P1-553).
        authorship={{
          sourceChecks: authorship.status === 'ready' ? authorship.rows.filter(needsReview).length : 0,
          open: checksOpen,
          onToggle: () => setChecksOpen(!checksOpen),
        }}
        // Only where the server let this member read requests (admins and recruiters, AGENTS.md 1.3).
        request={
          canRequest
            ? {
                count: target.length,
                onPreview: () => open(target),
                preview: <EvidenceRequestPreview view={request} />,
              }
            : undefined
        }
      />
      <AuthorshipChecks
        open={checksOpen}
        onOpenChange={setChecksOpen}
        view={authorship.status === 'ready' ? authorship : { status: 'error', onRetry: router.refresh }}
        // "Ask them to walk through it live" (AIV-P1-106): that candidate's draft in the same preview; nothing is sent
        // until the person confirms. Left out for hiring owners, as every request action is.
        onAskLive={
          canRequest ? (row) => void request.onOpen([{ candidateId: row.candidateId, name: row.name }]) : undefined
        }
      />
    </>
  );
}
