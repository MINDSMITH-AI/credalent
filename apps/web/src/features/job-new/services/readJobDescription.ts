'use server';

import { DocumentUnreadable, readDocument } from '@credalent/documents';
import { log } from '@credalent/observability';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { DESCRIPTION_MAX } from '../domain/jobNew.ts';
import { MAX_JOB_FILE_BYTES, type ReadFileResult } from '../domain/jobFile.ts';

/**
 * "Or drop a PDF or Word file here" (AIV-P1-670): reads the file's text on the server, in memory, and returns it for the
 * description box. Nothing is stored here (the original is kept only when the job is saved) and nothing of the file, not its
 * name or text, reaches a log or an error: a failure is one fixed status. The kind is judged by the file's content, never
 * its name or type (`readDocument`). An admin or recruiter of the active workspace only (`job.create`); anyone else gets 403.
 */
export async function readJobDescription(form: FormData): Promise<ReadFileResult> {
  try {
    const allowed = await inActiveWorkspace(async (ctx) => {
      await getWorkspaces().authorize(ctx, 'job.create');
      return true;
    });
    if (!allowed) forbidden();
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) return { status: 'unreadable' };
    if (file.size > MAX_JOB_FILE_BYTES) return { status: 'tooLarge' };
    // shortcut: read on the web server's own thread, with the reader's caps only (the CV check adds a worker thread with a
    // time and memory limit for strangers' files); this is a signed-in recruiter's file, so move the limits into
    // @credalent/documents and use them here if recruiters upload files they did not receive from a client.
    const document = await readDocument(new Uint8Array(await file.arrayBuffer()));
    // Cut by a cap (pages or characters): half a description is worse than none.
    if (document.truncated) return { status: 'tooLong' };
    const text = document.text.trim();
    // More than the description box holds (and the draft and the save accept) is too long, not half a description.
    if (text.length > DESCRIPTION_MAX) return { status: 'tooLong' };
    return text ? { status: 'read', text } : { status: 'noText' };
  } catch (error) {
    unstable_rethrow(error);
    // The name and fixed reason only: never the file's name or text (AGENTS.md 1.2).
    log.warn({ area: 'job-new', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'file read failed');
    if (error instanceof DocumentUnreadable)
      return {
        status:
          error.reason === 'unsupported' ? 'unsupported' : error.reason === 'too_large' ? 'tooLarge' : 'unreadable',
      };
    return { status: 'unreadable' };
  }
}
