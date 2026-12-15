'use client';
import type { ComponentProps } from 'react';
import { HowItWorks, type Selection } from '@/features/marketing-home/components/HowItWorks.tsx';
import { RoleFamilies } from '@/features/marketing-home/components/RoleFamilies.tsx';
import { Tour } from '@/features/marketing-home/components/Tour.tsx';
import { useStepController } from '@/features/marketing-home/hooks/useStepController.ts';

export function HiringGuide(props: Omit<ComponentProps<typeof HowItWorks>, keyof Selection>) {
  return <HowItWorks {...props} {...useStepController()} />;
}
export function ProductTour(props: Omit<ComponentProps<typeof Tour>, keyof Selection>) {
  return <Tour {...props} {...useStepController()} />;
}
export function FamilyGuide(props: Omit<ComponentProps<typeof RoleFamilies>, keyof Selection>) {
  const qa = props.rows.findIndex((row) => row.key === 'qa_test_automation');
  return <RoleFamilies {...props} {...useStepController(Math.max(0, qa))} />;
}
