import type { EvidenceItemView, ReferenceView, StructuredReference } from '@credalent/evidence';
import type { UseFormRegister, FieldErrors } from 'react-hook-form';

export { referenceSchema } from '@credalent/evidence';

/** The form's values before validation: every control holds a string. */
export type DraftReference = Record<Exclude<keyof StructuredReference, 'claims'>, string> & {
  claims: { itemId: string; answer: string; notes: string }[];
};
export type ReferenceFormView = {
  register: UseFormRegister<DraftReference>;
  errors: FieldErrors<DraftReference>;
  failure: ReferenceError | null;
  fields: { id: string }[];
  remove: (index: number) => void;
  isDirty: boolean;
  isSubmitting: boolean;
  onSubmit: () => Promise<void>;
  onCancel: () => void;
  onClaimChosen: () => void;
  onOverlapToChange: () => void;
  onAdd: () => void;
  guard: { asking: boolean; onKeepEditing: () => void; onDiscard: () => void };
};

export const referenceHref = (candidateId: string, jobId: string) =>
  '/app/candidates/' + candidateId + '/reference?job=' + jobId;
export const isReferable = (item: EvidenceItemView, jobId: string) =>
  item.source.kind !== 'reference_call' &&
  item.source.kind !== 'interview_note' &&
  item.competencies.some((c) => c.jobId === jobId);

export type ReferenceFormData = {
  candidateId: string;
  jobId: string;
  today: string;
  /** The candidate's name for the trail back; null while none is read. */
  name: string | null;
  options: { id: string; excerpt: string; source: string }[];
};

export type ReferenceError =
  'reference_role' | 'reference_claim' | 'overlap_order' | 'overlap_future' | 'called_on' | 'failed';

export function referenceError(reason: string | undefined): ReferenceError {
  switch (reason) {
    case 'reference_role':
    case 'reference_claim':
    case 'overlap_order':
    case 'overlap_future':
    case 'called_on':
      return reason;
    default:
      return 'failed';
  }
}

// A referee's words and the score's provenance are distinct. Only a nominated referee can confirm a claim.
export function referenceAnswers(references: readonly ReferenceView[], itemId: string) {
  return [
    ...new Set(
      references.flatMap((reference) =>
        reference.claims.flatMap((claim) => {
          if (claim.itemId !== itemId || claim.answer === 'could_not_say') return [];
          if (claim.answer === 'confirmed' && reference.origin !== 'nominated') return [];
          return [claim.answer];
        }),
      ),
    ),
  ];
}
