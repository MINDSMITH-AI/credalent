'use client';

import { useState } from 'react';

/** The month picked on the chart; "Why sales changed" shows it. Nothing is read again. */
export function useSalesController(month: string) {
  const [picked, setPicked] = useState(month);
  return { picked, setPicked };
}
