// The worker thread's whole job (readSure.ts): one file in, its text and layout out, or null when not sure of them.
import { parentPort, workerData } from 'node:worker_threads';
import { readSureIn } from './readSure.ts';

// A worker's port has no origin: the rule is for window.postMessage.
/* oxlint-disable unicorn/require-post-message-target-origin */
void readSureIn((workerData as { bytes: Uint8Array }).bytes).then(
  (doc) => parentPort?.postMessage(doc),
  () => parentPort?.postMessage(null),
);
