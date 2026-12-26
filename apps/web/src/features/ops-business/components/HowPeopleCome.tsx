'use client';

import type { HowPeopleComeView } from '../domain/howPeopleCome.ts';

export function HowPeopleCome({ view }: { view: HowPeopleComeView }) {
  return <p>{view.today}</p>;
}
