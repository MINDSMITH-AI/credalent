'use client';

import { useState } from 'react';
import type { Period } from '../domain/businessHome.ts';

/** The page's own choices: the Month / Whole year switch and the month picked on the chart. Nothing is read again. */
export function useBusinessHomeController(month: string) {
  const [period, setPeriod] = useState<Period>('month');
  const [picked, setPicked] = useState(month);
  return { period, setPeriod, picked, setPicked };
}
