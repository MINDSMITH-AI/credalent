'use client';

import { HelpHome, type HelpHomeProps } from '@/features/support/components/HelpHome.tsx';
import { useFollowController } from '@/features/support/hooks/useFollowController.ts';
import { useHelpController } from '@/features/support/hooks/useHelpController.ts';

export function HelpClient(props: Omit<HelpHomeProps, 'query' | 'onQueryChange' | 'follow'>) {
  return <HelpHome {...props} {...useHelpController()} follow={useFollowController()} />;
}
