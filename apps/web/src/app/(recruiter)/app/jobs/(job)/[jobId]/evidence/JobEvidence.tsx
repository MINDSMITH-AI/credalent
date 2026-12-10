'use client';

import type { FollowUpPolicy } from '@credalent/evidence';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { AuthorshipChecks } from '@/features/evidence/components/AuthorshipChecks.tsx';
import type { AuthorshipChecksData } from '@/features/evidence/domain/authorshipChecks.ts';
import { EvidenceRequestPreview } from '@/features/evidence-requests/components/EvidenceRequestPreview.tsx';
import { useEvidenceRequestController } from '@/features/evidence-requests/hooks/useEvidenceRequestController.ts';
import { EvidenceMatrix } from '@/features/job-evidence/components/EvidenceMatrix.tsx';
import { draftReady, nothingBacked, type JobEvidenceData } from '@/features/job-evidence/domain/jobEvidence.ts';
import { useEvidenceMatrixController } from '@/features/job-evidence/hooks/useEvidenceMatrixController.ts';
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
  const view = useEvidenceMatrixController(data);
  // "Request evidence from N" (AIV-P1-107): the ranking's and profile's own preview and send, never a second copy.
  const request = useEvidenceRequestController({
    jobId: data.jobId,
    jobTitle: data.jobTitle ?? '',
    canSend: canSendEvidence,
    policy: followUpPolicy,
    // The request column and the count re-read the sent requests.
    onSent: router.refresh,
  });
  // The preview opens above the panel and takes focus; when it closes, focus goes back to the button that opened it (a
  // sent request removes that button, so nothing is refocused then).
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (request.status !== 'idle' || !opener.current) return;
    if (opener.current.isConnected) opener.current.focus();
    opener.current = null;
  }, [request.status]);
  const drafted = draftReady(data.rows);
  const canRequest = data.requests && data.jobTitle !== null;
  const open = (rows: typeof data.rows) =>
    void request.onOpen(rows.map((row) => ({ candidateId: row.personId, name: row.name })));
  return (
    <>
      <EvidenceMatrix
        view={view}
        // The next step (AIV-P1-278): the first of those with nothing backed, as many as one preview takes. shortcut: at
        // most MAX_REQUEST at a time; asking everyone at once is AIV-P2-119 (#989).
        onRequestUnbacked={canRequest ? () => open(nothingBacked(data.rows).slice(0, MAX_REQUEST)) : undefined}
        // A cell's "Request evidence" (AIV-P1-333): that candidate's own draft, in the same preview.
        onRequestCell={canRequest ? (row) => open([row]) : undefined}
        // Only where the server let this member read requests (admins and recruiters, AGENTS.md 1.3).
        request={
          canRequest
            ? {
                count: drafted.length,
                onPreview: () => open(drafted),
                preview: <EvidenceRequestPreview view={request} />,
              }
            : undefined
        }
      />
      <AuthorshipChecks
        view={authorship.status === 'ready' ? authorship : { status: 'error', onRetry: router.refresh }}
        // "Ask them to walk through it live" (AIV-P1-106): that candidate's draft in the same preview; nothing is sent
        // until the person confirms. Left out for hiring owners, as every request action is.
        onAskLive={
          canRequest
            ? (row, button) => {
                opener.current = button;
                void request.onOpen([{ candidateId: row.candidateId, name: row.name }]);
              }
            : undefined
        }
      />
    </>
  );
}
