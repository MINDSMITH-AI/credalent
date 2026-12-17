'use client';

import { useState } from 'react';
import { CV_MAX_BYTES, type CvCheckModel, type CvCheckState, type JobOption } from '../domain/cvCheck.ts';
import { checkCv } from '../services/checkCv.ts';

export function useCvCheckController(jobs: JobOption[], chosen: string | null): CvCheckModel {
  const [job, setJob] = useState(chosen);
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<CvCheckState>({ phase: 'idle' });
  return {
    jobs,
    job,
    /** One job at a time: choosing another drops the last answer. */
    onJob: (next: string) => {
      setJob(next);
      setState({ phase: 'idle' });
    },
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
      setState(await checkCv(file, job));
    },
  };
}
