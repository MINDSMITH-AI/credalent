import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { usePolling } from '@/features/polling';
import { ALREADY_PLUS, PLUS_PAID, type CheckoutFailure, type CheckoutStep } from '../domain/checkout.ts';
import { startPlusCheckout } from '../services/startPlusCheckout.ts';

const POLL_MS = 2000;

/** The payment page: opens Stripe's page, and while a payment is being confirmed reads the plan again until it is. */
export function useCheckoutController(
  step: CheckoutStep,
  services = { startPlusCheckout, leaveTo: (url: string) => window.location.assign(url) },
) {
  const router = useRouter();
  const [pending, run] = usePending();
  const [failed, setFailed] = useState<CheckoutFailure | null>(null);
  // Stays pressed while the browser leaves for Stripe.
  const [leaving, setLeaving] = useState(false);
  usePolling(step === 'confirming', () => router.refresh(), POLL_MS);
  return {
    pending: pending || leaving,
    failed,
    onPay: () =>
      run(async () => {
        setFailed(null);
        const result = await services.startPlusCheckout().catch(() => 'failed' as const);
        if (result === 'confirming') return router.push(PLUS_PAID as Route);
        if (result === 'already_plus') return router.push(ALREADY_PLUS as Route);
        if (typeof result === 'string') return setFailed(result);
        setLeaving(true);
        services.leaveTo(result.url);
      }),
  };
}
