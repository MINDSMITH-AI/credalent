import { strToU8, zipSync } from 'fflate';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sortFolder } from '../domain/pickCvs.ts';
import { openZip } from './openZip.ts';

// AIV-P2-166: a zip or folder of CVs, opened in the browser. Synthetic file names only.
const MB = 1024 * 1024;
const cv = strToU8('synthetic cv');
const archive = (files: Record<string, Uint8Array>) => zipSync(files);
const named = (names: string[]) => Object.fromEntries(names.map((n) => [n, cv]));
const open = (bytes: Uint8Array) => openZip(new File([bytes as BlobPart], 'sample.zip'));
const numbered = (count: number, ext = 'pdf') => Array.from({ length: count }, (_, i) => `cv-sample-${i}.${ext}`);

/** Rewrites every central directory header, where fflate reads sizes and the zip format keeps its flags. */
function patch(bytes: Uint8Array, at: (header: DataView) => void) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  for (let i = 0; i < bytes.length - 4; i++)
    if (view.getUint32(i, true) === 0x02014b50) at(new DataView(bytes.buffer, bytes.byteOffset + i));
  return bytes;
}

describe('openZip', () => {
  it('keeps the PDF, Word and image files, lists the others, and ignores system entries', async () => {
    const names = [...numbered(40), ...numbered(8, 'docx').map((n) => `sub/${n}`)];
    const picked = await open(
      archive(
        named([
          ...names,
          'cv-sample-9.JPG',
          'notes.txt',
          'photo.gif',
          'inner.zip',
          '__MACOSX/._cv-sample-1.pdf',
          '.DS_Store',
        ]),
      ),
    );
    expect(picked.cvs).toHaveLength(49);
    expect(picked.cvs[47]?.name).toBe('cv-sample-7.docx');
    expect(await picked.cvs[0]?.text()).toBe('synthetic cv');
    expect(picked.leftOut).toEqual(['notes.txt', 'photo.gif', 'inner.zip'].map((name) => ({ name, reason: 'type' })));
    expect(picked.error).toBeNull();
  });

  // SAFETY: mutation check: removed the declared-size check -> the oversized-entry test failed
  it('never inflates an entry that declares more than 10 MB', async () => {
    // fflate calls a zip damaged past deflate's best ratio, so the entry is large enough to declare 500 MB.
    const bytes = archive({ 'big.pdf': randomBytes(600 * 1024), 'small.pdf': cv });
    let first = true;
    patch(bytes, (header) => {
      if (first) header.setUint32(24, 500 * MB, true);
      first = false;
    });
    const picked = await open(bytes);
    expect(picked.cvs.map((f) => f.name)).toEqual(['small.pdf']);
    expect(picked.leftOut).toEqual([{ name: 'big.pdf', reason: 'size' }]);
  });

  it('refuses CVs that declare more than 1 GB in total before inflating any', async () => {
    const entry = randomBytes(11 * 1024);
    const files = Object.fromEntries(numbered(110).map((n) => [n, entry]));
    const bytes = patch(archive(files), (header) => header.setUint32(24, 10 * MB, true));
    expect(await open(bytes)).toMatchObject({ cvs: [], error: 'tooLarge' });
  });

  it.each([
    ['password protected', patch(archive(named(['cv.pdf'])), (h) => h.setUint16(8, 1, true)), 'zipProtected'],
    ['damaged', strToU8('PK not really a zip'), 'zipDamaged'],
    ['with no PDF or Word CV', archive(named(['notes.txt'])), 'zipEmpty'],
    ['with 1,001 CVs', archive(named(numbered(1001))), 'tooMany'],
  ])('takes nothing from a zip %s', async (_what, bytes, error) => {
    expect(await open(bytes)).toMatchObject({ cvs: [], error });
  });

  it('takes 1,000 CVs', async () => {
    expect((await open(archive(named(numbered(1000))))).cvs).toHaveLength(1000);
  });
});

const inFolder = (path: string, size = 1) => ({
  path,
  file: new File([new Uint8Array(size)], path.slice(path.lastIndexOf('/') + 1)),
});

describe('sortFolder', () => {
  it('takes CVs from subfolders, even of a folder whose own name starts with a dot', () => {
    const picked = sortFolder([inFolder('.cvs/a/b/cv.PDF'), inFolder('.cvs/big.docx', 11 * MB), inFolder('.cvs/~$x')]);
    expect(picked.cvs.map((f) => f.name)).toEqual(['cv.PDF']);
    expect(picked.leftOut).toEqual([{ name: 'big.docx', reason: 'size' }]);
  });

  it('says a folder has no CVs, and refuses more than 1,000', () => {
    expect(sortFolder([inFolder('f/notes.txt')])).toMatchObject({ error: 'folderEmpty', cvs: [] });
    expect(sortFolder(numbered(1001).map((n) => inFolder(`f/${n}`)))).toMatchObject({ error: 'tooMany', cvs: [] });
  });
});
