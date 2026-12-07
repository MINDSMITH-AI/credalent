'use client';

import { sendAndLink } from '@/features/candidate-applications/services/answerRequest.ts';
import { PortalPage, PortalSent } from '@/features/evidence-portal/components/PortalPage.tsx';
import type { PortalView as Page } from '@credalent/evidence';
import { usePortalController } from '@/features/evidence-portal/hooks/usePortalController.ts';
import { usePortalSentController } from '@/features/evidence-portal/hooks/usePortalSentController.ts';

/** The candidate's page: a token answers it; with none it is the recruiter's preview (AIV-P1-038). */
export function Portal({
  token,
  page,
  offersLink = false,
}: {
  token: string | null;
  page: Page;
  offersLink?: boolean;
}) {
  const model = usePortalController(token, page, { sendAndLink: offersLink ? sendAndLink : undefined });
  return <PortalPage page={page} model={model} />;
}

/** A link already answered (AIV-P1-042): only "Delete what I sent". */
export function Sent({ token, page }: { token: string; page: Page }) {
  return <PortalSent page={page} model={usePortalSentController(token)} />;
}
