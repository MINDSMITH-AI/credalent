'use client';

import type { ReportView } from '../domain/report.ts';

export function Report({ view }: { view: ReportView }) {
  return <p>{view.today}</p>;
}
