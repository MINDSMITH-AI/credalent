import { createHmac, timingSafeEqual } from 'node:crypto';
import { deriveKey } from './seal.ts';

// The signed "Ask us to delete your data" link every candidate email carries (AIV-P2-090, AGENTS.md 1.9). Since
// AIV-P1-408 the token is version (1 byte) | expiresAt (4 bytes, Unix seconds) | the workspace and candidate ids (32 raw
// bytes) | HMAC-SHA256 over all of them, base64url: opaque ids only, never a name or address. The key is its own secret
// (DELETE_LINK_KEYS), one per version, so rotating it never breaks a link already sent, nor does rotating the column
// key. The workspace logo an email shows (AIV-P2-078) is still signed under a key derived from the column key.

/** A link works for 30 days from the email that carries it (AIV-P1-408). */
export const DELETE_LINK_DAYS = 30;

export type DeleteLinks = {
  /** The token for one candidate of one workspace, signed with the current key version, valid for 30 days. */
  token(workspaceId: string, candidateId: string): string;
  /**
   * The ids a token was signed for, or null for a token that is malformed, changed, expired, of the old format or signed
   * with a key version no longer listed: one answer, so the page says the same for each.
   */
  verify(token: string): { workspaceId: string; candidateId: string } | null;
};

const KEY_ENTRY = /^(\d{1,3}):([A-Za-z0-9+/]{43}=)$/;

/**
 * DELETE_LINK_KEYS: `<version>:<base64 32 bytes>` entries, comma-separated, the current one first and the previous one
 * after it, so links signed before a rotation still verify. Throws, naming no value, on anything else.
 */
export function parseDeleteLinkKeys(value: string): { current: number; keys: Map<number, Buffer> } {
  const keys = new Map<number, Buffer>();
  for (const entry of value.split(',')) {
    const [, version, key] = KEY_ENTRY.exec(entry.trim()) ?? [];
    const n = Number(version);
    if (!version || !key || n > 255 || keys.has(n)) throw new Error('DELETE_LINK_KEYS is not valid');
    keys.set(n, Buffer.from(key, 'base64'));
  }
  return { current: [...keys.keys()][0] ?? 0, keys };
}

/**
 * Where DELETE_LINK_KEYS is not set yet (local, dev, test; env.ts requires it in the pilot and production): version 0,
 * a key derived from the column key for this purpose alone.
 * shortcut: dev signs delete links under a key derived from the column key until the owner adds delete-link-keys to Key
 * Vault and the web app (docs/runbooks/pilot-environment.md); drop this fallback once every environment has it.
 */
export const fallbackDeleteLinkKeys = (base64ColumnKey: string): string =>
  `0:${deriveKey(base64ColumnKey, 'credalent notifications delete link v2 fallback').toString('base64')}`;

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

const mac = (key: Buffer, signed: Buffer) => createHmac('sha256', key).update(signed).digest();

export function createDeleteLinks(keyList: string, now: () => Date = () => new Date()): DeleteLinks {
  const { current, keys } = parseDeleteLinkKeys(keyList);
  return {
    token(workspaceId, candidateId) {
      const signed = Buffer.alloc(37);
      signed.writeUInt8(current, 0);
      signed.writeUInt32BE(Math.floor(now().getTime() / 1000) + DELETE_LINK_DAYS * 24 * 60 * 60, 1);
      const ids = Buffer.concat([bytesOf(workspaceId), bytesOf(candidateId)]);
      if (ids.length !== 32) throw new Error('A signed link needs two uuids');
      ids.copy(signed, 5);
      return Buffer.concat([signed, mac(keys.get(current) as Buffer, signed)]).toString('base64url');
    },
    verify(token) {
      const raw = Buffer.from(token, 'base64url');
      // Re-encoding refuses a token that decodes the same but is spelled differently (the last character's spare bits).
      if (raw.length !== 69 || raw.toString('base64url') !== token) return null;
      const signed = raw.subarray(0, 37);
      const key = keys.get(signed.readUInt8(0));
      // SAFETY: mutation check: skip the HMAC verification -> "refuses a token with one character changed" failed
      if (!key || !timingSafeEqual(raw.subarray(37), mac(key, signed))) return null;
      // SAFETY: mutation check: expiry check removed from verifyDeleteLink -> expired-delete-link-refused test failed
      if (signed.readUInt32BE(1) * 1000 <= now().getTime()) return null;
      return { workspaceId: uuidOf(signed.subarray(5, 21)), candidateId: uuidOf(signed.subarray(21, 37)) };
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
