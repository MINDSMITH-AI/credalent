// The worker thread's whole job (cvThread.ts): one file in, its check or null out. Nothing of the file leaves it.
import { parentPort, workerData } from 'node:worker_threads';
import { matchJob } from '../domain/cv-check/jobMatch.ts';
import { checkExtraction } from '../domain/cv-check/rows.ts';
import type { CvExtraction, CvJob } from '../domain/cv-check/types.ts';
import { readDocument as readCv } from '@credalent/documents';

// A worker's port has no origin: the rule is for window.postMessage.
/* oxlint-disable unicorn/require-post-message-target-origin */
// A fault in the job match leaves it out; the readability answer still goes.
function matched(doc: CvExtraction, job: CvJob) {
  try {
    return { match: matchJob(doc, job) };
  } catch {
    return undefined;
  }
}

const { bytes, job } = workerData as { bytes: Uint8Array; job?: CvJob };
void readCv(bytes)
  .then((doc) => ({ ...checkExtraction(doc), ...(job && matched(doc, job)) }))
  .then(
    (result) => parentPort?.postMessage(result),
    () => parentPort?.postMessage(null),
  );
