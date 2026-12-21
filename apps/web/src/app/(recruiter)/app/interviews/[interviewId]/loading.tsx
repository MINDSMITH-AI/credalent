import { ScorecardState } from '@/features/scorecard/components/ScorecardState.tsx';

export default function ScorecardLoading() {
  return <ScorecardState view={{ status: 'loading' }} />;
}
