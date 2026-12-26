'use client';

import type { ComponentProps } from 'react';
import { JoinForm } from '@/features/join/components/JoinSteps.tsx';
import type { AcceptError } from '@/features/members/domain/accept.ts';
import { useAcceptController } from '@/features/members/hooks/useAcceptController.ts';

type Props = Pick<ComponentProps<typeof JoinForm>, 'token' | 'label' | 'name'> & {
  errors: Record<AcceptError, string>;
};

export function Join({ errors, ...form }: Props) {
  const { state, action, pending } = useAcceptController();
  return <JoinForm {...form} action={action} pending={pending} error={state.error && errors[state.error]} />;
}
