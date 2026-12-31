// The worker thread's whole job (readSure.ts): one file in, its text and layout out, or null when it cannot be read, or
// `sure` was asked and we are not.
import { parentPort, workerData } from 'node:worker_threads';
import { readDocument } from './readDocument.ts';
import { readSureIn } from './readSure.ts';

const { bytes, sure } = workerData as { bytes: Uint8Array; sure: boolean };
// A worker's port has no origin: the rule is for window.postMessage.
/* oxlint-disable unicorn/require-post-message-target-origin */
void (sure ? readSureIn(bytes) : readDocument(bytes)).then(
  (doc) => parentPort?.postMessage(doc),
  () => parentPort?.postMessage(null),
);
