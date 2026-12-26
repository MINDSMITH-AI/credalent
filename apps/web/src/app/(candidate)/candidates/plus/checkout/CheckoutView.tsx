'use client';

import { Checkout, type CheckoutProps } from '@/features/candidate-plus/components/Checkout.tsx';
import { useCheckoutController } from '@/features/candidate-plus/hooks/useCheckoutController.ts';

export function CheckoutView(props: Pick<CheckoutProps, 'step' | 'price'>) {
  return <Checkout {...props} {...useCheckoutController(props.step)} />;
}
