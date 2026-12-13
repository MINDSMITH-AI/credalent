'use client';

import { useAskAssistant } from '@/features/assistant';
import { SettingsAreas } from '@/features/settings/components/SettingsAreas.tsx';
import type { ComponentProps } from 'react';

export function SettingsAreasClient(props: Omit<ComponentProps<typeof SettingsAreas>, 'onAsk'>) {
  return <SettingsAreas {...props} onAsk={useAskAssistant() ?? undefined} />;
}
