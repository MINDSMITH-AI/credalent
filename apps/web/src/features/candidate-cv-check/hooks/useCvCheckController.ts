'use client';

import { useState } from 'react';
import { CV_MAX_BYTES, type CvCheckModel, type CvCheckState } from '../domain/cvCheck.ts';
import { checkCv } from '../services/checkCv.ts';

export function useCvCheckController(): CvCheckModel {
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<CvCheckState>({ phase: 'idle' });
  return {
    file,
    state,
    /** A new or removed file clears the last answer, so no result is shown beside another file's name. */
    onFile: (next: File | null) => {
      setFile(next);
      setState(next && next.size > CV_MAX_BYTES ? { phase: 'error', error: 'tooLarge' } : { phase: 'idle' });
    },
    onRun: async () => {
      if (!file) return;
      setState({ phase: 'running' });
      setState(await checkCv(file));
    },
  };
}
