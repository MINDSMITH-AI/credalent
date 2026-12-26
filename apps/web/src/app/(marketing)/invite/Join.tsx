'use client';

import { useState, type ComponentProps } from 'react';
import { JoinForm } from '@/features/join/components/JoinSteps.tsx';
import type { AcceptError } from '@/features/members/domain/accept.ts';
import { useAcceptController } from '@/features/members/hooks/useAcceptController.ts';

type Props = Pick<ComponentProps<typeof JoinForm>, 'token' | 'label'> & {
  /** "Your name", asked only of an account that has none; `suggested` is the name the inviter typed, if any. */
  name: { label: string; suggested: string; maxLength: number } | null;
  errors: Record<AcceptError, string>;
};

export function Join({ errors, name, ...form }: Props) {
  const { state, action, pending } = useAcceptController();
  // Held here so a refused join keeps the name as typed.
  const [typed, setTyped] = useState(name?.suggested ?? '');
  return (
    <JoinForm
      {...form}
      name={name && { label: name.label, maxLength: name.maxLength, value: typed, onChange: setTyped }}
      action={action}
      pending={pending}
      error={state.error && errors[state.error]}
    />
  );
}
