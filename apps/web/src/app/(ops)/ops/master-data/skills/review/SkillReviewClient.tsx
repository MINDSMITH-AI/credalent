'use client';

import { SkillReviewQueue } from '@/features/ops/components/SkillReviewQueue.tsx';
import type { DraftModel } from '@/features/ops/domain/catalogueEditor.ts';
import type { ProposalRow } from '@/features/ops/domain/skillReview.ts';
import { useSkillReviewController } from '@/features/ops/hooks/useSkillReviewController.ts';

/** The review queue page's client side: its controller wired to the presentational queue. */
export function SkillReviewClient({ draft, rows }: { draft: DraftModel; rows: ProposalRow[] }) {
  return <SkillReviewQueue view={useSkillReviewController(rows, draft)} />;
}
