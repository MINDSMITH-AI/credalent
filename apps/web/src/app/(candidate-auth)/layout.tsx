import type { ReactNode } from 'react';
import { candidateSite } from '@/server/flags';

// The candidate door on the shared AuthPage (AIV-P1-348): no site shell around it, like the recruiter sign-in. Closed
// with the rest of the candidate site while the pilot runs (AIV-P2-094).
export default function CandidateAuthLayout({ children }: { children: ReactNode }) {
  candidateSite();
  return children;
}
