import { describe, expect, it } from 'vitest';
import { createBlobStore } from './blobs.ts';

// AIV-P1-419 (CodeQL js/incomplete-url-substring-sanitization): the SAS protocol follows the endpoint's parsed scheme.
// Offline: a SAS is signed locally with Azurite's well-known development key, no request is made.
const protocolOf = async (url: string) => {
  const store = createBlobStore({ url, developmentStorage: true });
  const signed = await store.readUrl('cvs/file', new Date('2030-01-01T00:00:00Z'), 'application/pdf');
  return new URL(signed).searchParams.get('spr');
};

describe('blob SAS protocol', () => {
  // SAFETY: mutation check: the protocol check made constant https -> the Azurite (http) case failed
  it.each([
    ['https://account.blob.core.windows.net', 'https'],
    ['http://127.0.0.1:10000/devstoreaccount1', 'https,http'],
  ])('%s signs with spr=%s', async (url, spr) => {
    expect(await protocolOf(url)).toBe(spr);
  });
});

describe('blob read link name (AIV-P1-707)', () => {
  // SAFETY: mutation check: the download name dropped from the SAS -> the cv.pdf case failed (the browser would use the blob name)
  it.each([
    ['http://127.0.0.1:10000/devstoreaccount1', 'cv.pdf', 'attachment; filename="cv.pdf"'],
    ['https://account.blob.core.windows.net', 'cv.docx', 'attachment; filename="cv.docx"'],
    ['https://account.blob.core.windows.net', undefined, 'attachment'],
  ])('%s with name %s signs rscd=%s', async (url, name, rscd) => {
    const store = createBlobStore({ url, developmentStorage: true });
    const signed = await store.readUrl('cvs/file', new Date('2030-01-01T00:00:00Z'), 'application/pdf', name);
    expect(new URL(signed).searchParams.get('rscd')).toBe(rscd);
  });
});
