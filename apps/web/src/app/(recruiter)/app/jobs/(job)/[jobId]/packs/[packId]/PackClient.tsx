'use client';

import { useTranslations } from '@credalent/i18n/react';
import { useAskAssistant } from '@/features/assistant';
import type { BrandingView } from '@/features/branding';
import { DecisionPack } from '@/features/decision-pack/components/DecisionPack.tsx';
import type { ClientLinks, PackPage } from '@/features/decision-pack/domain/pack.ts';
import { useDecideHoldController } from '@/features/decision-pack/hooks/useDecideHoldController.ts';
import { useMemberFactsController } from '@/features/decision-pack/hooks/useMemberFactsController.ts';
import { usePackNoteController } from '@/features/decision-pack/hooks/usePackNoteController.ts';
import { useRecordDecisionsController } from '@/features/decision-pack/hooks/useRecordDecisionsController.ts';
import { useResultsController } from '@/features/decision-pack/hooks/useResultsController.ts';
import { useShareController } from '@/features/decision-pack/hooks/useShareController.ts';
import { useRecordHireController } from '@/features/decision-pack/hooks/useRecordHireController.ts';

/**
 * The decision pack with "Record the decision" (AIV-P2-012): the recruiter's choices live in the controller (AIV-P1-217).
 * Admins and recruiters write the note for the hiring owner and what they know about each member (AIV-P1-174). Once
 * decided, the recruiter records the hire (AIV-P2-032).
 */
export function PackClient({
  pack,
  links = null,
  branding,
}: {
  pack: PackPage;
  links?: ClientLinks | null;
  branding?: BrandingView;
}) {
  const record = useRecordDecisionsController(pack, undefined, links?.links);
  const note = usePackNoteController(pack);
  const facts = useMemberFactsController(pack);
  const share = useShareController(pack, links?.hiringOwner ?? null);
  const results = useResultsController(pack, links);
  const t = useTranslations('decisionPack.hire.preview');
  const hire = useRecordHireController(pack, t('defaultReason', { job: pack.job }));
  const hold = useDecideHoldController(pack);
  const ask = useAskAssistant();
  return (
    <DecisionPack
      view={{ status: 'ready', pack }}
      record={record}
      hire={hire}
      hold={hold}
      note={note}
      facts={facts}
      share={links ? { view: share, links, results } : undefined}
      branding={branding}
      onAsk={ask ?? undefined}
    />
  );
}
