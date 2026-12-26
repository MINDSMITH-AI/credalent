'use client';

import { BusinessHome } from '@/features/ops-business/components/BusinessHome.tsx';
import type { BusinessHomeView } from '@/features/ops-business/domain/businessHome.ts';
import { useBusinessHomeController } from '@/features/ops-business/hooks/useBusinessHomeController.ts';

export function BusinessHomeClient(props: { view: BusinessHomeView; real: boolean; canOpen: boolean }) {
  const { period, setPeriod, picked, setPicked } = useBusinessHomeController(props.view.month);
  return <BusinessHome {...props} period={period} onPeriod={setPeriod} picked={picked} onPick={setPicked} />;
}
