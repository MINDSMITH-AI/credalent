import { useTranslations } from '@credalent/i18n/react';
import { useState } from 'react';
import type { PlanAudience } from '../domain/plans.ts';
import { usePlanText } from './usePlanText.ts';

/** Which audience's plans the list shows, and the confirmation of the last change to a plan (AIV-P5-027). */
export function usePlansController() {
  const t = useTranslations('ops.plans');
  const text = usePlanText();
  const [audience, setAudience] = useState<PlanAudience>('workspace');
  const [notice, setNotice] = useState<string | null>(null);
  return {
    text,
    audience,
    onAudienceChange: (value: string) => setAudience(value === 'candidate' ? 'candidate' : 'workspace'),
    notice,
    onDone: (name: string) => setNotice(t('notice', { name })),
    onDefaultChanged: (name: string, isDefault: boolean) =>
      setNotice(t(isDefault ? 'defaultPlan.done' : 'defaultPlan.cleared', { name })),
  };
}
