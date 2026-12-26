'use client';

import type { SupportFiguresView } from '../domain/supportFigures.ts';

export function SupportFigures({ view }: { view: SupportFiguresView }) {
  return <p>{view.today}</p>;
}
