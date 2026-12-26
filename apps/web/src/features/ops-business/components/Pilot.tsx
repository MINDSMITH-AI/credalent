'use client';

import type { PilotView } from '../domain/pilot.ts';

export function Pilot({ view }: { view: PilotView }) {
  return <p>{view.today}</p>;
}
