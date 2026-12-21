// Runs a worker thread that reads one hostile file (AIV-P3-010, AIV-P1-704): terminated on time or memory, so the
// process that asked keeps answering. Shared by the free CV check and the CV link reader.
import type { Worker } from 'node:worker_threads';
import { DocumentUnreadable } from './readDocument.ts';

export const THREAD_TIMEOUT_MS = 10_000;
// resourceLimits caps the JavaScript heap only; decompressed streams are ArrayBuffers outside it, so both are watched.
export const THREAD_MAX_HEAP_MB = 192;
const MAX_MEMORY_BYTES = 256 * 1024 * 1024;
const WATCH_MS = 50;

/** The worker's one message, or `DocumentUnreadable` on a null answer, a timeout, too much memory or a crash. */
export async function inThread<T>(worker: Worker, timeoutMs = THREAD_TIMEOUT_MS): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let watch: NodeJS.Timeout | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      const fail = () => reject(new DocumentUnreadable());
      worker.once('message', (result: T | null) => (result ? resolve(result) : fail()));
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
