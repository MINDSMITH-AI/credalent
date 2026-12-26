'use client';

import { HelpHome, type HelpHomeProps } from '@/features/support/components/HelpHome.tsx';
import { useHelpController } from '@/features/support/hooks/useHelpController.ts';

export function HelpClient(props: Omit<HelpHomeProps, 'query' | 'onQueryChange'>) {
  return <HelpHome {...props} {...useHelpController()} />;
}
