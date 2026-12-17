import type { CvCheckResult } from '@credalent/candidate-accounts';
import { CV_CHECK_URL, type CvCheckState } from '../domain/cvCheck.ts';

/** Sends the file's bytes alone: no name, no type. The address carries the public job's slug and nothing of the CV. */
export async function checkCv(file: Blob, job: string | null): Promise<CvCheckState> {
  try {
    const url = job ? `${CV_CHECK_URL}?job=${encodeURIComponent(job)}` : CV_CHECK_URL;
    const response = await fetch(url, { method: 'POST', body: file });
    if (response.ok) return { phase: 'done', result: (await response.json()) as CvCheckResult };
    const error = response.status === 429 ? 'limited' : response.status === 413 ? 'tooLarge' : 'unreadable';
    return { phase: 'error', error };
  } catch {
    return { phase: 'error', error: 'unreadable' };
  }
}
