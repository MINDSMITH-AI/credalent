import { useTranslations } from '@credalent/i18n/react';
import { useState } from 'react';
import type { PlanAudience } from '../domain/plans.ts';
import { usePlanText } from './usePlanText.ts';

/** Which audience's plans the list shows, and the confirmation of the last change to a plan (AIV-P5-027). */
export function usePlansController() {
  const t = useTranslations('ops.plans');
  const text = usePlanText();
  const [audience, setAudience] = useState<PlanAudience | 'deleted'>('workspace');
  const [notice, setNotice] = useState<string | null>(null);
  return {
    text,
    audience,
    onAudienceChange: (value: string) =>
      setAudience(value === 'candidate' || value === 'deleted' ? value : 'workspace'),
    notice,
    onDone: (name: string) => setNotice(t('notice', { name })),
    onDeleted: (name: string) => setNotice(t('remove.done', { name })),
    onRestored: (name: string) => setNotice(t('remove.restored', { name })),
    onDefaultChanged: (name: string, isDefault: boolean) =>
      setNotice(t(isDefault ? 'defaultPlan.done' : 'defaultPlan.cleared', { name })),
  };
}
