import { useState } from 'react';
import type { PlanAudience } from '../domain/plans.ts';

/** Which audience's plans the list shows: "Workspace plans" or "Candidate plans" (AIV-P5-027). */
export function usePlansController() {
  const [audience, setAudience] = useState<PlanAudience>('workspace');
  return {
    audience,
    onAudienceChange: (value: string) => setAudience(value === 'candidate' ? 'candidate' : 'workspace'),
  };
}
