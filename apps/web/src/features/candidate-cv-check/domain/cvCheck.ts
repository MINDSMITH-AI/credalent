import type { CvCheckResult } from '@credalent/candidate-accounts';
import { UPLOAD_LIMITS } from '@credalent/files';

// The free CV check (AIV-P3-010, AIV-P3-011): the file goes to our own route once and is kept nowhere.

export const CV_CHECK_URL = '/candidates/cv-check/run';
export const CV_MAX_BYTES = UPLOAD_LIMITS.cv.maxBytes;
/** The check reads a file's own text, so no photo. */
export const CV_CHECK_ACCEPT = '.pdf,.docx';

/** Keys under `cvCheck.errors`, but `tooLarge`, which is the limit's own sentence. */
export type CvCheckError = 'unreadable' | 'tooLarge' | 'limited';

export type CvCheckState =
  | { phase: 'idle' }
  | { phase: 'running' }
  | { phase: 'done'; result: CvCheckResult }
  | { phase: 'error'; error: CvCheckError };

/** A published job to check against: its public address and name. */
export type JobOption = { slug: string; title: string };

export type CvCheckModel = {
  jobs: JobOption[];
  /** The chosen job's slug; null when no job is published. */
  job: string | null;
  onJob: (slug: string) => void;
  file: File | null;
  state: CvCheckState;
  onFile: (file: File | null) => void;
  onRun: () => Promise<void>;
};
