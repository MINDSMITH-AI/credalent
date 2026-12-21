// The worker thread's whole job (readLinks.ts): one file in, its links out. Nothing of the file leaves it.
import { parentPort, workerData } from 'node:worker_threads';
import { readLinksIn } from './readLinks.ts';

// A worker's port has no origin: the rule is for window.postMessage.
/* oxlint-disable unicorn/require-post-message-target-origin */
// An empty list is a truthy answer for the parent; null means the read failed.
void readLinksIn((workerData as { bytes: Uint8Array }).bytes).then(
  (links) => parentPort?.postMessage(links),
  () => parentPort?.postMessage(null),
);
