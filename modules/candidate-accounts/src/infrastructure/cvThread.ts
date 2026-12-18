// A visitor's file is read away from the web process's own thread (AIV-P3-010): a hostile one is terminated on time or
// memory, and the app keeps answering.
import { Worker } from 'node:worker_threads';
import type { CvCheckResult, CvJob } from '../domain/cv-check/types.ts';
import { DocumentUnreadable as CvUnreadable } from '@credalent/documents';

const TIMEOUT_MS = 10_000;
// resourceLimits caps the JavaScript heap only; decompressed streams are ArrayBuffers outside it, so both are watched.
// The web replica has 1 GiB and the route reads two files at once at most.
const MAX_HEAP_MB = 192;
const MAX_MEMORY_BYTES = 256 * 1024 * 1024;
const WATCH_MS = 50;

const reader = (bytes: Uint8Array, job?: CvJob) =>
  new Worker(new URL('./cvWorker.ts', import.meta.url), {
    // In an object: Next's bundle spreads workerData to add its own keys, which would unmake a bare array.
    workerData: { bytes, job },
    resourceLimits: { maxOldGenerationSizeMb: MAX_HEAP_MB },
  });

/** `start` and `timeoutMs` are for the tests. Throws `CvUnreadable` on a bad file, a timeout, too much memory or a crash. */
export async function checkInThread(
  bytes: Uint8Array,
  job?: CvJob,
  start: (bytes: Uint8Array, job?: CvJob) => Worker = reader,
  timeoutMs = TIMEOUT_MS,
): Promise<CvCheckResult> {
  const worker = start(bytes, job);
  let timer: NodeJS.Timeout | undefined;
  let watch: NodeJS.Timeout | undefined;
  try {
    return await new Promise<CvCheckResult>((resolve, reject) => {
      const fail = () => reject(new CvUnreadable());
      worker.once('message', (result: CvCheckResult | null) => (result ? resolve(result) : fail()));
      worker.once('error', fail);
      worker.once('exit', fail);
      timer = setTimeout(fail, timeoutMs);
      watch = setInterval(() => {
        worker.getHeapStatistics().then(
          (heap) => {
            if (heap.used_heap_size + heap.external_memory > MAX_MEMORY_BYTES) fail();
          },
          () => undefined,
        );
      }, WATCH_MS);
    });
  } finally {
    clearTimeout(timer);
    clearInterval(watch);
    await worker.terminate();
  }
}
