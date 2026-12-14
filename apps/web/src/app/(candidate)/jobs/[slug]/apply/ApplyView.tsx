'use client';

import type { ApplySource } from '@credalent/intake';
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
  /** `linkedin` from a LinkedIn-tagged link (AIV-P3-018); scoped to this page, so another job's tab cannot overwrite it. */
  source?: ApplySource;
};

// The client boundary: the controller owns the fields, the CV upload and the send.
export function ApplyView({ title, slug, competencies, email, competencyCount, prefill, source }: Props) {
  const model = useApplyController(slug, email, { ...prefill, ...(source && { source }) });
  return model.phase === 'sent' ? (
    <ApplySent title={title} slug={slug} competencyCount={competencyCount} withoutLinks={model.sentWithoutLinks} />
  ) : (
    <ApplyForm title={title} slug={slug} competencies={competencies} email={email} model={model} />
  );
}
