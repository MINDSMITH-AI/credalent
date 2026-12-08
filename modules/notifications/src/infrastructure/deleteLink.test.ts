import { describe, expect, it } from 'vitest';
import { createDeleteLinks, fallbackDeleteLinkKeys, parseDeleteLinkKeys } from './deleteLink.ts';

// AIV-P2-090, AIV-P1-408: the signed delete-data link, versioned and time-limited. Synthetic ids only.
const KEY1 = Buffer.from('test-only-not-a-secret-32-bytes!').toString('base64');
const KEY2 = Buffer.from('another-test-only-key-32-bytes!!').toString('base64');
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const W2 = '0190d4a2-0000-7000-8000-000000000002';
const SARA = '0190d4a2-0000-7000-9000-0000000000aa';
const SENT = new Date('2026-12-01T09:00:00Z');
const at = (iso: string) => () => new Date(iso);
const DAY = 24 * 60 * 60 * 1000;

describe('delete-data link', () => {
  const links = createDeleteLinks(`1:${KEY1}`, () => SENT);

  it('verifies to the workspace and candidate it was signed for, and carries neither id in clear', () => {
    const token = links.token(W1, SARA);
    expect(token).toMatch(/^[\w-]{92}$/);
    expect(token).not.toContain(SARA);
    expect(token).not.toContain(SARA.replaceAll('-', ''));
    expect(links.verify(token)).toEqual({ workspaceId: W1, candidateId: SARA });
  });

  // SAFETY: mutation check: skipped the HMAC verification in verify -> this test failed
  it('Scenario: A tampered link is refused: one character changed, wherever it is', () => {
    const token = links.token(W1, SARA);
    for (let i = 0; i < token.length; i++) {
      const changed = token.slice(0, i) + (token[i] === 'A' ? 'B' : 'A') + token.slice(i + 1);
      expect(links.verify(changed)).toBeNull();
    }
  });

  it('Scenario: A tampered link is refused: another candidate id or workspace, another key, junk', () => {
    expect(links.verify(createDeleteLinks(`1:${KEY2}`, () => SENT).token(W1, SARA))).toBeNull();
    const raw = Buffer.from(links.token(W1, SARA), 'base64url');
    Buffer.from(W2.replaceAll('-', ''), 'hex').copy(raw, 5);
    expect(links.verify(raw.toString('base64url'))).toBeNull();
    expect(links.verify('')).toBeNull();
    expect(links.verify('not a token')).toBeNull();
  });

  // SAFETY: mutation check: expiry check removed from verifyDeleteLink -> expired-delete-link-refused test failed
  it('expired-delete-link-refused: Scenario: An expired link is refused 30 days after it was signed', () => {
    const token = links.token(W1, SARA);
    expect(createDeleteLinks(`1:${KEY1}`, () => new Date(SENT.getTime() + 30 * DAY - 1000)).verify(token)).toEqual({
      workspaceId: W1,
      candidateId: SARA,
    });
    expect(createDeleteLinks(`1:${KEY1}`, () => new Date(SENT.getTime() + 30 * DAY)).verify(token)).toBeNull();
    expect(createDeleteLinks(`1:${KEY1}`, at('2027-06-01T00:00:00Z')).verify(token)).toBeNull();
  });

  it('refuses an old-format link (AIV-P2-090: ids and HMAC, no version or expiry)', () => {
    expect(links.verify('A'.repeat(86))).toBeNull();
  });

  it('Scenario: Key rotation keeps recent links working: the previous version still verifies, the new one signs', () => {
    const before = links.token(W1, SARA);
    const rotated = createDeleteLinks(`2:${KEY2},1:${KEY1}`, at('2026-12-02T09:00:00Z'));
    expect(rotated.verify(before)).toEqual({ workspaceId: W1, candidateId: SARA });
    const after = rotated.token(W1, SARA);
    expect(Buffer.from(after, 'base64url')[0]).toBe(2);
    // Once the previous version is dropped from the list, its links stop working.
    expect(createDeleteLinks(`2:${KEY2}`, () => SENT).verify(before)).toBeNull();
    expect(createDeleteLinks(`2:${KEY2}`, () => SENT).verify(after)).toEqual({ workspaceId: W1, candidateId: SARA });
  });

  it('a key version is bound to its key: a token relabelled with another listed version is refused', () => {
    const raw = Buffer.from(createDeleteLinks(`2:${KEY2},1:${KEY1}`, () => SENT).token(W1, SARA), 'base64url');
    raw[0] = 1;
    expect(createDeleteLinks(`2:${KEY2},1:${KEY1}`, () => SENT).verify(raw.toString('base64url'))).toBeNull();
  });
});

describe('DELETE_LINK_KEYS', () => {
  it('takes the first entry as current and every entry for verifying', () => {
    const { current, keys } = parseDeleteLinkKeys(` 7:${KEY1} , 6:${KEY2}`);
    expect(current).toBe(7);
    expect([...keys.keys()]).toEqual([7, 6]);
  });

  it('refuses a missing version, a short key, a version over 255, a repeated version, and names no value', () => {
    for (const bad of ['', KEY1, `1:${KEY1.slice(4)}`, `256:${KEY1}`, `1:${KEY1},1:${KEY2}`])
      expect(() => parseDeleteLinkKeys(bad)).toThrow(/^DELETE_LINK_KEYS is not valid$/);
  });

  it('the fallback is version 0 under a key that is not the column key itself', () => {
    const fallback = fallbackDeleteLinkKeys(KEY1);
    expect(fallback.startsWith('0:')).toBe(true);
    expect(fallback).not.toContain(KEY1);
    expect(
      createDeleteLinks(fallback, () => SENT).verify(createDeleteLinks(fallback, () => SENT).token(W1, SARA)),
    ).toEqual({ workspaceId: W1, candidateId: SARA });
  });
});
