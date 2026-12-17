import type { CvCheckResult } from '@credalent/candidate-accounts';
import { CV_CHECK_URL, type CvCheckState } from '../domain/cvCheck.ts';

/** Sends the file's bytes alone: no name, no type, nothing in the address. */
export async function checkCv(file: Blob): Promise<CvCheckState> {
  try {
    const response = await fetch(CV_CHECK_URL, { method: 'POST', body: file });
    if (response.ok) return { phase: 'done', result: (await response.json()) as CvCheckResult };
    const error = response.status === 429 ? 'limited' : response.status === 413 ? 'tooLarge' : 'unreadable';
    return { phase: 'error', error };
  } catch {
    return { phase: 'error', error: 'unreadable' };
  }
}
