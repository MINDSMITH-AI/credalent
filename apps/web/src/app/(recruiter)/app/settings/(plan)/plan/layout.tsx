import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { pilotMode } from '@/server/flags';
import { teamGate } from '../../members/teamGate.ts';

const PlanGate = teamGate('workspace.plan');

// Above the loading state, so the answers are a real 404 in the pilot (ADR-023 point 12) and a real 403 for anyone but
// the workspace's owner (ADR-029 point 9).
export default function PlanLayout(props: { children: ReactNode }) {
  if (pilotMode()) notFound();
  return PlanGate(props);
}
