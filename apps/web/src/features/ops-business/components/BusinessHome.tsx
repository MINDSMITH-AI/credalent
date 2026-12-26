'use client';

import type { BusinessHomeView } from '../domain/businessHome.ts';

export function BusinessHome({ view }: { view: BusinessHomeView }) {
  return <p>{view.today}</p>;
}
