// The worker thread's whole job (cvThread.ts): one file in, its check or null out. Nothing of the file leaves it.
import { parentPort, workerData } from 'node:worker_threads';
import { checkExtraction } from '../domain/cv-check/rows.ts';
import { readCv } from './cvReaders.ts';

// A worker's port has no origin: the rule is for window.postMessage.
/* oxlint-disable unicorn/require-post-message-target-origin */
void readCv((workerData as { bytes: Uint8Array }).bytes).then(
  (doc) => parentPort?.postMessage(checkExtraction(doc)),
  () => parentPort?.postMessage(null),
);
