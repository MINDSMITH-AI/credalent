import { useState, useTransition } from 'react';
import { setCodeReading } from '../services/setCodeReading.ts';

/** The job's code reading switch (AIV-P1-194): what is stored, a change in flight and a failed one. */
export function useCodeReadingController(jobId: string, on: boolean) {
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  return {
    on,
    pending,
    failed,
    onToggle: () =>
      start(async () => {
        setFailed(false);
        try {
          setFailed(!(await setCodeReading({ jobId, on: !on })).ok);
        } catch {
          setFailed(true);
        }
      }),
  };
}
