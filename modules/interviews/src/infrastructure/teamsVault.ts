import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';
import type { TeamsVault } from '../application/teams.ts';

// The Teams connection's secrets (AIV-P1-198): one 32-byte key (Key Vault secret teams-token-encryption-key, base64),
// split with HKDF into an AES-256-GCM key for the refresh tokens and an HMAC key for the connect state, so no key has two
// uses. The sealing is the send log's (modules/notifications/src/infrastructure/seal.ts), copied: modules share no code.

const stateSchema = z.strictObject({
  purpose: z.enum(['connect', 'transcripts']),
  workspaceId: z.uuid(),
  userId: z.uuid(),
  challenge: z.string(),
  expiresAt: z.number(),
});

export function createTeamsVault(base64Key: string): TeamsVault {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) throw new Error('The Teams token encryption key must be 32 bytes, base64');
  const derive = (info: string) => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), info, 32));
  const aesKey = derive('credalent teams token seal v1');
  const hmacKey = derive('credalent teams connect state v1');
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
