import type { PracticalFacts } from '@credalent/intake';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { factsDraft, type FactsDraft } from '@/features/candidate-apply/domain/practicalDetails.ts';
import { errorKeys, factsDraftSchema, type FactsView } from '../domain/practicalFacts.ts';
import * as actions from '../services/practicalFacts.ts';

/**
 * "Add practical facts" / "Edit practical facts" (AIV-P2-163): the dialog opens filled from what is stored, and Save is
 * the only thing that writes. A refused or failed save keeps the dialog open with what was typed; the action's
 * revalidation brings the stored facts back to the page.
 */
export function usePracticalFactsController(
  { applicationId, facts }: { applicationId: string; facts: PracticalFacts | null },
  services: Pick<typeof actions, 'setPracticalFacts'> = actions,
): FactsView {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const form = useForm<FactsDraft, unknown, PracticalFacts>({
    resolver: zodResolver<FactsDraft, unknown, PracticalFacts>(factsDraftSchema),
    defaultValues: factsDraft(facts),
  });
  const { isSubmitting } = form.formState;
  return {
    open,
    onOpenChange(next) {
      if (isSubmitting) return;
      // Before the dialog's fields mount, so each starts from what is stored now.
      if (next) form.reset(factsDraft(facts));
      setFailed(false);
      setOpen(next);
    },
    register: form.register,
    // An untouched amount keeps a range recorded earlier; a typed one is both its ends.
    salaryAmount: form.register('salary.min', { onChange: (e) => form.setValue('salary.max', e.target.value) }),
    errors: errorKeys(form.formState.errors),
    pending: isSubmitting,
    failed,
    onSubmit: form.handleSubmit(async (value) => {
      setFailed(false);
      // A throw would reach the error boundary and take what was typed with it.
      const result = await services
        .setPracticalFacts({ applicationId, facts: value })
        .catch(() => ({ ok: false, error: 'failed' }) as const);
      if (result.ok) return setOpen(false);
      if (result.error === 'failed') return setFailed(true);
      form.setError((result.field.split('.')[1] ?? 'root') as keyof FactsDraft, { message: result.message });
    }),
  };
}
