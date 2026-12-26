'use client';

import type { ProfitView } from '../domain/profit.ts';

export function Profit({ view }: { view: ProfitView }) {
  return <p>{view.today}</p>;
}
