import type { CandidateCv } from '@credalent/evidence';

/** What the card says of a stored CV's read, in the words of the CV parse states (AIV-P1-707). */
export type CvReadState = 'read' | 'reading' | 'notRead' | 'unreadable';
/** Whether its file may be opened now: the scan has not settled it, or it is not available (infected, rejected, gone). */
export type CvFileState = 'ready' | 'waiting' | 'unavailable';

/** One stored CV on the profile's CV card; opaque ids and a date, never the file's name. */
export type CvDownload = {
  sourceId: string;
  fileId: string | null;
  read: CvReadState;
  file: CvFileState;
  /** ISO time the CV came in; the card shows it in the viewer's time zone. */
  addedAt: string;
};

const READ: Record<CandidateCv['status'], CvReadState> = {
  parsed: 'read',
  pending: 'reading',
  waiting: 'notRead',
  unreadable: 'unreadable',
  refused: 'unreadable',
  failed: 'unreadable',
};

/** `states` is the files module's scan status by file id; a file it does not know is gone. */
export function cvDownloads(cvs: readonly CandidateCv[], states: ReadonlyMap<string, string>): CvDownload[] {
  return cvs.map(({ sourceId, fileId, status, addedAt }) => {
    const state = fileId ? states.get(fileId) : undefined;
    return {
      sourceId,
      fileId,
      read: READ[status],
      // SAFETY: only a clean file is offered; the route refuses anything else too (a pending scan reads "not yet").
      file: state === 'clean' ? 'ready' : state === 'pending' ? 'waiting' : 'unavailable',
      addedAt: addedAt.toISOString(),
    };
  });
}
