import {
  baseName,
  isSystemEntry,
  leftOutReason,
  MAX_PICK_BYTES,
  MAX_PICK_CVS,
  MAX_PICK_FILES,
  refused,
  type LeftOut,
  type Picked,
  type PickError,
} from '../domain/pickCvs.ts';

// Opens a zip of CVs in the browser (AIV-P2-166): nothing is sent to a server until each CV inside uploads as usual.

export const isZip = (name: string) => /\.zip$/i.test(name);

class Refused extends Error {
  readonly reason: PickError;
  constructor(reason: PickError) {
    super(reason);
    this.reason = reason;
  }
}

/** Whether any entry has the zip format's "encrypted" bit, read from the central directory: fflate does not say. */
function isEncrypted(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is 22 bytes plus a comment of at most 65,535.
  for (let end = bytes.length - 22; end >= Math.max(0, bytes.length - 65_557); end--) {
    if (view.getUint32(end, true) !== 0x06054b50) continue;
    let at = view.getUint32(end + 16, true);
    for (let n = view.getUint16(end + 10, true); n > 0; n--) {
      if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return false;
      if (view.getUint16(at + 8, true) & 1) return true;
      at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return false;
  }
  return false;
}

// A stored entry is copied by its packed size, a deflated one inflated to its declared size.
const weight = (e: { size: number; originalSize: number }) => Math.max(e.size, e.originalSize);

/**
 * The PDF and Word files of one zip. Two passes: the first reads only the directory and applies every limit, so nothing
 * is inflated from a refused zip; the second inflates the CVs alone, each into a buffer of its declared size.
 */
// shortcut: fflate's synchronous unzip holds the tab for a moment on a large zip; move it to a worker if recruiters
// report a freeze.
export async function openZip(zip: File): Promise<Picked> {
  if (zip.size > MAX_PICK_BYTES) return refused('tooLarge');
  // Offline, or a release since the page loaded: the zip is not at fault.
  const fflate = await import('fflate').catch(() => null);
  if (!fflate) return refused('zipNotLoaded');
  const { unzipSync } = fflate;
  try {
    const bytes = new Uint8Array(await zip.arrayBuffer());
    if (isEncrypted(bytes)) return refused('zipProtected');
    const leftOut: LeftOut[] = [];
    let entries = 0;
    let cvs = 0;
    let total = 0;
    unzipSync(bytes, {
      filter: (e) => {
        if (++entries > MAX_PICK_FILES) throw new Refused('tooMany');
        if (isSystemEntry(e.name)) return false;
        const reason = leftOutReason(e.name, weight(e));
        if (reason) leftOut.push({ name: baseName(e.name), reason });
        else if (++cvs > MAX_PICK_CVS) throw new Refused('tooMany');
        else if ((total += weight(e)) > MAX_PICK_BYTES) throw new Refused('tooLarge');
        return false;
      },
    });
    if (!cvs) return refused('zipEmpty', leftOut);
    const inflated = unzipSync(bytes, {
      // SAFETY: mutation check: removed the declared-size check -> the oversized-entry test failed
      filter: (e) => !isSystemEntry(e.name) && !leftOutReason(e.name, weight(e)),
    });
    return {
      cvs: Object.entries(inflated).map(([path, data]) => new File([data as BlobPart], baseName(path))),
      leftOut,
      error: null,
    };
  } catch (error) {
    // Anything else is a zip fflate cannot read.
    return refused(error instanceof Refused ? error.reason : 'zipDamaged');
  }
}
