import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { z } from 'zod';

// The secrets of a delegated connection (AIV-P1-198, AIV-P2-173): one 32-byte key (a Key Vault secret, base64) split with
// HKDF, so the sealed column, the signed state and any webhook secret never share a key. The sealing is the send log's
// (modules/notifications/src/infrastructure/seal.ts).

/** A 32-byte key for one purpose (`info`), derived from the base64 column key. */
export function deriveKey(base64Key: string, info: string): Buffer {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) throw new Error('A token encryption key must be 32 bytes, base64');
  return Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), info, 32));
}

export type Vault<S> = {
  seal(value: string): string;
  /** The value, or null when it was changed or sealed with another key. */
  open(sealed: string): string | null;
  sign(state: S): string;
  /** The state, or null when it is not one this app signed. */
  read(signed: string): S | null;
  /** PKCE: a verifier the browser keeps, and the challenge Microsoft is given. */
  newVerifier(): string;
  challengeOf(verifier: string): string;
};

export function createVault<S>(
  base64Key: string,
  /** The two HKDF labels. Changing one makes what was sealed or signed with it unreadable. */
  labels: { seal: string; state: string },
  stateSchema: z.ZodType<S>,
): Vault<S> {
  const aesKey = deriveKey(base64Key, labels.seal);
  const hmacKey = deriveKey(base64Key, labels.state);
  const mac = (body: string) => createHmac('sha256', hmacKey).update(body).digest();

  return {
    seal(value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', aesKey, iv);
      const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return ['v1', ...[iv, cipher.getAuthTag(), body].map((part) => part.toString('base64'))].join('.');
    },
    open(sealed) {
      const [version, iv, tag, body] = sealed.split('.');
      if (version !== 'v1' || !iv || !tag || !body) return null;
      try {
        const decipher = createDecipheriv('aes-256-gcm', aesKey, Buffer.from(iv, 'base64'), { authTagLength: 16 });
        decipher.setAuthTag(Buffer.from(tag, 'base64'));
        return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8');
      } catch {
        return null;
      }
    },
    sign(state) {
      const body = Buffer.from(JSON.stringify(state)).toString('base64url');
      return `${body}.${mac(body).toString('base64url')}`;
    },
    read(signed) {
      const [body = '', signature = ''] = signed.split('.');
      const given = Buffer.from(signature, 'base64url');
      const ours = mac(body);
      if (given.length !== ours.length || !timingSafeEqual(given, ours)) return null;
      return stateSchema.parse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')));
    },
    newVerifier: () => randomBytes(32).toString('base64url'),
    challengeOf: (verifier) => createHash('sha256').update(verifier).digest('base64url'),
  };
}
