'use client';

import { sendAndLink } from '@/features/candidate-applications/services/answerRequest.ts';
import type { BrandingView } from '@/features/branding/domain/branding.ts';
import { PortalPage, PortalSent } from '@/features/evidence-portal/components/PortalPage.tsx';
import type { PortalView as Page } from '@credalent/evidence';
import { usePortalController } from '@/features/evidence-portal/hooks/usePortalController.ts';
import { usePortalSentController } from '@/features/evidence-portal/hooks/usePortalSentController.ts';

/** The candidate's page: a token answers it; with none it is the recruiter's preview (AIV-P1-038). */
export function Portal({
  token,
  page,
  branding = null,
  offersLink = false,
}: {
  token: string | null;
  page: Page;
  /** The workspace's header (AIV-P2-079); null keeps Credalent's. */
  branding?: BrandingView | null;
  offersLink?: boolean;
}) {
  const model = usePortalController(token, page, { sendAndLink: offersLink ? sendAndLink : undefined });
  return <PortalPage page={page} model={model} branding={branding} />;
}

/** A link already answered (AIV-P1-042): only "Delete what I sent". */
export function Sent({ token, page, branding }: { token: string; page: Page; branding: BrandingView | null }) {
  return <PortalSent page={page} model={usePortalSentController(token)} branding={branding} />;
}
