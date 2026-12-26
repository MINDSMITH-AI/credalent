'use client';

import type { SalesView } from '../domain/sales.ts';

export function Sales({ view }: { view: SalesView }) {
  return <p>{view.today}</p>;
}
