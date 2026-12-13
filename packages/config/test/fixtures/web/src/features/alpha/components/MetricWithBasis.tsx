import { Kpi } from '@credalent/ui';

export function MetricWithBasis({ label, figure }: { label: string; figure: string | null }) {
  return <Kpi label={label} value={figure} basis="observed" basisLabel={label} notAvailableLabel={label} />;
}
