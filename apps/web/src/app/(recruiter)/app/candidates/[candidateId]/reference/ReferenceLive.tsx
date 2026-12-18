'use client';
import { ReferenceForm } from '@/features/evidence-profile/components/ReferenceForm.tsx';
import type { ReferenceFormData } from '@/features/evidence-profile/domain/references.ts';
import { useReferenceController } from '@/features/evidence-profile/hooks/useReferenceController.ts';

export function ReferenceLive({ data }: { data: ReferenceFormData }) {
  const view = useReferenceController(data);
  return <ReferenceForm data={data} view={view} />;
}
