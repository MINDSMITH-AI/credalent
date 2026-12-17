'use client';
import { startGitHubProof } from '@/features/evidence-portal/services/github.ts';

import type { PortalView } from '@credalent/evidence';
import * as services from '@/features/candidate-applications/services/answerRequest.ts';
import { PortalPage } from '@/features/evidence-portal/components/PortalPage.tsx';
import { usePortalController } from '@/features/evidence-portal/hooks/usePortalController.ts';

/** The upload portal run by the signed-in candidate's own actions: the request's id stands where the token does. */
export function RequestView({
  requestId,
  page,
  proofMessage,
}: {
  proofMessage: 'cancelled' | 'failed' | null;
  requestId: string;
  page: PortalView;
}) {
  return (
    <PortalPage
      page={page}
      model={usePortalController(requestId, page, { services, account: true, prove: startGitHubProof, proofMessage })}
    />
  );
}
