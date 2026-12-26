'use client';

import type { WhatIfView } from '../domain/whatIf.ts';

export function WhatIf({ view }: { view: WhatIfView }) {
  return <p>{view.today}</p>;
}
