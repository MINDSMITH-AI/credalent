import { useRef, useState } from 'react';

/**
 * One action at a time (AIV-P1-733). `run` ignores a call made while another runs (a second click can land before the
 * button is drawn disabled) and resolves it to `undefined`; `pending` is true until the work settles, also when it throws.
 */
export function usePending() {
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const run = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    if (busy.current) return undefined;
    busy.current = true;
    setPending(true);
    try {
      return await work();
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return [pending, run] as const;
}
