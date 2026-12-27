import { UPLOAD_LIMITS } from '@credalent/files';

// A zip or a folder of CVs (AIV-P2-166): which of its files go on the list, which are left out, and why. Names stay in
// the browser (AGENTS.md 1.2).

/** The most CVs one pick holds and the dialog lists at once (the ticket's proposed bound). */
export const MAX_PICK_CVS = 1000;
/** The most files a zip or folder is looked through. */
export const MAX_PICK_FILES = 10_000;
/** The most a zip, or the CVs inside one, may weigh: they are all held in the tab's memory until the dialog closes. */
export const MAX_PICK_BYTES = 1024 ** 3;

export type LeftOutReason = 'type' | 'size';
export type LeftOut = { name: string; reason: LeftOutReason };
/** Why nothing was taken from a pick: a key under `addApplicants.pickErrors`. */
export type PickError =
  | 'zipNotLoaded'
  | 'zipProtected'
  | 'zipDamaged'
  | 'zipEmpty'
  | 'folderEmpty'
  | 'folderUnreadable'
  | 'tooMany'
  | 'tooLarge';

/** One refused zip or folder; `name` is the zip's, '' for a folder. */
export type PickRefusal = { name: string; error: PickError };

export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** What the operating system or Word adds beside the files: ignored without a line. */
export const isSystemEntry = (path: string) =>
  path.endsWith('/') ||
  path.split('/').some((part) => part === '__MACOSX' || part.startsWith('.') || part.startsWith('~$')) ||
  /^(thumbs\.db|desktop\.ini)$/i.test(baseName(path));

/**
 * Why a file of a zip or folder is not a CV to upload, or null when it is one. An image counts only when picked by itself
 * (AIV-P1-757): an export's images are headshots, ID scans and certificates.
 */
export function leftOutReason(name: string, size: number): LeftOutReason | null {
  if (!/\.(?:pdf|docx)$/i.test(name)) return 'type';
  return size > UPLOAD_LIMITS.cv.maxBytes ? 'size' : null;
}

export type Picked = { cvs: File[]; leftOut: LeftOut[]; error: PickError | null };

export const refused = (error: PickError, leftOut: LeftOut[] = []): Picked => ({ cvs: [], leftOut, error });

/** A folder's files, sorted into CVs and left out. `path` starts with the folder's own name. */
export function sortFolder(files: readonly { file: File; path: string }[]): Picked {
  if (files.length > MAX_PICK_FILES) return refused('tooMany');
  const cvs: File[] = [];
  const leftOut: LeftOut[] = [];
  for (const { file, path } of files) {
    // The chosen folder's own name never hides its files.
    if (isSystemEntry(path.slice(path.indexOf('/') + 1))) continue;
    const reason = leftOutReason(file.name, file.size);
    if (reason) leftOut.push({ name: file.name, reason });
    else cvs.push(file);
  }
  if (cvs.length > MAX_PICK_CVS) return refused('tooMany');
  return cvs.length ? { cvs, leftOut, error: null } : refused('folderEmpty', leftOut);
}
