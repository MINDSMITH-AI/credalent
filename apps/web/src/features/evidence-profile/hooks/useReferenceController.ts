import type { StructuredReference } from '@credalent/evidence';
import { zodResolver } from '@hookform/resolvers/zod';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useLeaveGuard } from '@/features/forms';
import { profileHref } from '../domain/profile.ts';
import {
  referenceSchema,
  type ReferenceError,
  type ReferenceFormData,
  type DraftReference,
  type ReferenceFormView,
} from '../domain/references.ts';
import { recordReference } from '../services/reference.ts';

export function useReferenceController({ candidateId, jobId, today }: ReferenceFormData): ReferenceFormView {
  const router = useRouter();
  const href = profileHref(candidateId, jobId);
  const [failure, setFailure] = useState<ReferenceError | null>(null);
  const form = useForm<DraftReference, unknown, StructuredReference>({
    resolver: zodResolver<DraftReference, unknown, StructuredReference>(referenceSchema(today)),
    // A field is first checked when it is left, then on every change, so its error goes once it is fixed (AIV-P1-775).
    mode: 'onTouched',
    reValidateMode: 'onChange',
    // Every control has its empty value here, or an untouched select already counts as a change to lose.
    defaultValues: {
      candidateId,
      jobId,
      calledOn: today,
      calledRole: '',
      relativeLevel: '',
      origin: '',
      overlapFrom: '',
      overlapTo: '',
      claims: [{ itemId: '', notes: '', answer: '' }],
    },
  });
  const { isDirty, isSubmitting, errors } = form.formState;
  const guard = useLeaveGuard(isDirty);
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'claims' });
  const submit = form.handleSubmit(async (value) => {
    setFailure(null);
    try {
      const error = await recordReference(value);
      if (error) {
        setFailure(error);
        return;
      }
      form.reset(value);
      router.replace((href + '#references') as Route);
    } catch {
      setFailure('failed');
    }
  });
  return {
    register: form.register,
    errors,
    isDirty,
    isSubmitting,
    fields,
    remove,
    guard,
    failure,
    onSubmit: submit,
    onCancel: () => guard.leaveTo(href),
    // The same claim twice is the list's error, not this field's, so it is checked again with the list.
    onClaimChosen: () => {
      if (errors.claims?.root || errors.claims?.message) void form.trigger('claims');
    },
    // The order error sits on "from"; checked only once shown, so an untouched "from" is not marked wrong early.
    onOverlapToChange: () => {
      if (errors.overlapFrom) void form.trigger('overlapFrom');
    },
    onAdd: () => append({ itemId: '', notes: '', answer: '' }),
  };
}
