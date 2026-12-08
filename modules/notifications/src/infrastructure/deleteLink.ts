import { createHmac, timingSafeEqual } from 'node:crypto';
import { deriveKey } from './seal.ts';

// The signed "Ask us to delete your data" link every candidate email carries (AIV-P2-090, AGENTS.md 1.9). The token is
// the workspace and candidate ids as 32 raw bytes and their HMAC-SHA256, base64url: opaque ids only, never a name or
// address, and a key derived from the column key, so no new secret is needed. The workspace logo an email shows
// (AIV-P2-078) is signed the same way, for the workspace and logo file ids, under its own derived key.

export type DeleteLinks = {
  /** The token for one candidate of one workspace. */
  token(workspaceId: string, candidateId: string): string;
  /** The ids a token was signed for, or null for a token that is malformed, changed or signed with another key. */
  verify(token: string): { workspaceId: string; candidateId: string } | null;
};

const bytesOf = (uuid: string) => Buffer.from(uuid.replaceAll('-', ''), 'hex');
const uuidOf = (bytes: Buffer) => bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/** The hosted workspace logo in an email: `<origin>/l/logo/<token>`, public, so the token is its only credential. */
export type LogoLinks = {
  token(workspaceId: string, fileId: string): string;
  verify(token: string): { workspaceId: string; fileId: string } | null;
};

/** Two uuids and their HMAC under a key derived for `purpose`, so a token of one purpose never verifies for another. */
function signedIds(base64Key: string, purpose: string) {
  const key = deriveKey(base64Key, purpose);
  const mac = (ids: Buffer) => createHmac('sha256', key).update(ids).digest();
  return {
    token(first: string, second: string) {
      const ids = Buffer.concat([bytesOf(first), bytesOf(second)]);
      if (ids.length !== 32) throw new Error('A signed link needs two uuids');
      return Buffer.concat([ids, mac(ids)]).toString('base64url');
    },
    verify(token: string): [string, string] | null {
      const raw = Buffer.from(token, 'base64url');
      // Re-encoding refuses a token that decodes the same but is spelled differently (the last character's spare bits).
      if (raw.length !== 64 || raw.toString('base64url') !== token) return null;
      const ids = raw.subarray(0, 32);
      // SAFETY: mutation check: skip the HMAC verification -> "refuses a token with one character changed" failed
      if (!timingSafeEqual(raw.subarray(32), mac(ids))) return null;
      return [uuidOf(ids.subarray(0, 16)), uuidOf(ids.subarray(16))];
    },
  };
}

export function createDeleteLinks(base64Key: string): DeleteLinks {
  const signed = signedIds(base64Key, 'credalent notifications delete link v1');
  return {
    token: signed.token,
    verify(token) {
      const ids = signed.verify(token);
      return ids && { workspaceId: ids[0], candidateId: ids[1] };
    },
  };
}

export function createLogoLinks(base64Key: string): LogoLinks {
  const signed = signedIds(base64Key, 'credalent notifications logo link v1');
  return {
    token: signed.token,
    verify(token) {
      const ids = signed.verify(token);
      return ids && { workspaceId: ids[0], fileId: ids[1] };
    },
  };
}
