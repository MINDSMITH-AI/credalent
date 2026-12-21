// A visitor's file is read away from the web process's own thread (AIV-P3-010): a hostile one is terminated on time or
// memory, and the app keeps answering (the shared `inThread` of @credalent/documents).
import { Worker } from 'node:worker_threads';
import { inThread, THREAD_MAX_HEAP_MB, THREAD_TIMEOUT_MS } from '@credalent/documents';
import type { CvCheckResult, CvJob } from '../domain/cv-check/types.ts';

const reader = (bytes: Uint8Array, job?: CvJob) =>
  new Worker(new URL('./cvWorker.ts', import.meta.url), {
    // In an object: Next's bundle spreads workerData to add its own keys, which would unmake a bare array.
    workerData: { bytes, job },
    resourceLimits: { maxOldGenerationSizeMb: THREAD_MAX_HEAP_MB },
  });

/** `start` and `timeoutMs` are for the tests. Throws `DocumentUnreadable` on a bad file, a timeout, too much memory or a crash. */
export const checkInThread = (
  bytes: Uint8Array,
  job?: CvJob,
  start: (bytes: Uint8Array, job?: CvJob) => Worker = reader,
  timeoutMs = THREAD_TIMEOUT_MS,
): Promise<CvCheckResult> => inThread<CvCheckResult>(start(bytes, job), timeoutMs);
