import { checkUpload, settledMessage, uploadRequestFor, type DirectUpload, type Purpose } from '../domain/files.ts';
import * as actions from './files.ts';
import { putBlob } from './putBlob.ts';

export const uploadDefaults = { ...actions, putBlob, pollMs: 2000, maxPolls: 90 };
// shortcut: a scan still pending after ten times the usual wait (about 30 minutes) is shown as failed; poll on if the
// scanner's real worst case is ever longer.
const GIVE_UP = 10;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One file's upload (AIV-P0-016): the limits checked in the browser, then on the server; the file PUT straight to Blob
 * storage with progress; then its status polled until the scan settles it, usually within three minutes; after that
 * `checking` turns `slow` and polling goes on (AIV-P2-064). Polling stops once `alive` turns false (a reset, a newer
 * file, a closed dialog). The file's bytes never pass through the web app: no server action carries them.
 * Returns the file's id once one was issued, whatever became of it, so a caller can discard it (AIV-P1-530).
 * `jobId` is the job the file is for, where there is one: a recruiter in a group's upload names it (ADR-029 point 11).
 */
export async function uploadFile(
  purpose: Purpose,
  file: File,
  setState: (next: DirectUpload) => void,
  alive: () => boolean,
  s: typeof uploadDefaults = uploadDefaults,
  jobId?: string,
): Promise<string | undefined> {
  const request = uploadRequestFor(purpose, file);
  // A 0-byte file is the wrong file, not the wrong type or size (AIV-P1-497).
  const refused = file.size === 0 ? 'empty' : checkUpload(request);
  if (refused) {
    setState({ phase: 'error', message: refused });
    return;
  }
  setState({ phase: 'uploading', percent: 0 });
  let fileId: string | undefined;
  try {
    const ticket = await s.requestUpload(jobId ? { ...request, jobId } : request);
    if (!ticket.ok) {
      setState({ phase: 'error', message: ticket.error });
      return;
    }
    fileId = ticket.fileId;
    const stored = await s.putBlob(ticket.uploadUrl, file, request.contentType, (percent) =>
      setState({ phase: 'uploading', percent }),
    );
    if (!stored) {
      setState({ phase: 'error', message: 'failed' });
      return fileId;
    }
    setState({ phase: 'checking' });
    let status = await s.completeUpload(ticket.fileId, jobId);
    for (let polls = 0; status === 'pending' && polls < s.maxPolls * GIVE_UP; polls++) {
      if (polls === s.maxPolls) setState({ phase: 'checking', slow: true });
      await wait(s.pollMs);
      if (!alive()) return fileId;
      status = await s.uploadStatus(ticket.fileId, jobId);
    }
    setState(
      status === 'clean'
        ? { phase: 'done', fileId: ticket.fileId }
        : { phase: 'error', message: settledMessage(status) },
    );
  } catch {
    setState({ phase: 'error', message: 'failed' });
  }
  return fileId;
}
