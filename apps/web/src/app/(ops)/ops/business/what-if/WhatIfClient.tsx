'use client';

import { WhatIf } from '@/features/ops-business/components/WhatIf.tsx';
import type { WhatIfView } from '@/features/ops-business/domain/whatIf.ts';
import { useWhatIfController } from '@/features/ops-business/hooks/useWhatIfController.ts';

export function WhatIfClient({ view }: { view: WhatIfView }) {
  return <WhatIf {...useWhatIfController(view)} />;
}
