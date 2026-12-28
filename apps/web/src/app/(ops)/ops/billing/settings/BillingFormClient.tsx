'use client';

import { BillingForm } from '@/features/ops/components/BillingForm.tsx';
import type { BillingForm as Form } from '@/features/ops/domain/billingFields.ts';
import { useBillingFormController } from '@/features/ops/hooks/useBillingFormController.ts';

export function BillingFormClient({ form, cancelHref }: { form: Form; cancelHref: string }) {
  return <BillingForm view={useBillingFormController(form)} cancelHref={cancelHref} />;
}
