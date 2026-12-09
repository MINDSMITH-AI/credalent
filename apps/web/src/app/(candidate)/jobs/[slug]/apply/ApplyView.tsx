'use client';

import type { ApplyCompetency } from '@credalent/jobs';
import type { ApplyPrefill } from '@/features/candidate-apply/domain/apply.ts';
import { ApplyForm, ApplySent } from '@/features/candidate-apply/components/ApplyForm.tsx';
import { useApplyController } from '@/features/candidate-apply/hooks/useApplyController.ts';

type Props = {
  title: string;
  slug: string;
  competencies: ApplyCompetency[];
  email: string;
  competencyCount: number;
  prefill: ApplyPrefill;
};

// The client boundary: the controller owns the fields, the CV upload and the send.
export function ApplyView({ title, slug, competencies, email, competencyCount, prefill }: Props) {
  const model = useApplyController(slug, email, prefill);
  return model.phase === 'sent' ? (
    <ApplySent title={title} slug={slug} competencyCount={competencyCount} withoutLinks={model.sentWithoutLinks} />
  ) : (
    <ApplyForm title={title} slug={slug} competencies={competencies} email={email} model={model} />
  );
}
