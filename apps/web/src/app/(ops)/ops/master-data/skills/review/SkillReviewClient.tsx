'use client';

import { SkillReviewQueue } from '@/features/ops/components/SkillReviewQueue.tsx';
import type { DraftModel } from '@/features/ops/domain/catalogueEditor.ts';
import type { ProposalRow } from '@/features/ops/domain/skillReview.ts';
import { useSkillReviewController } from '@/features/ops/hooks/useSkillReviewController.ts';

/** The review queue page's client side: its controller wired to the presentational queue. */
export function SkillReviewClient({
  draft,
  rows,
  readOnly = false,
}: {
  draft: DraftModel;
  rows: ProposalRow[];
  readOnly?: boolean;
}) {
  return (
    <SkillReviewQueue view={useSkillReviewController(rows, draft)} readOnly={readOnly} asks={draft.asks ?? false} />
  );
}
