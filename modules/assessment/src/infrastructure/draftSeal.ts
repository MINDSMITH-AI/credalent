import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { DraftSeal } from '../application/calibration.ts';

// "Calibrate with AI" (AIV-P2-142): the server seals each draft it produced, and only a view confirmed with its seal,
// unchanged, is stored as `ai_draft`. Nothing is stored before a person confirms, so the seal travels with the draft
// in the browser. HMAC-SHA256 with a key derived by HKDF from the app's secret for this purpose alone, so the secret is
// never used for two things.

/** A seal key from `secret` (the app's session secret, at least 32 characters). */
export function draftSeal(secret: string): DraftSeal {
  const key = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), 'credalent calibration draft seal v1', 32));
  const mac = (fields: readonly string[]) => createHmac('sha256', key).update(JSON.stringify(fields)).digest();
  return {
    sign: (fields) => mac(fields).toString('base64url'),
    verify(fields, seal) {
      const given = Buffer.from(seal, 'base64url');
      const expected = mac(fields);
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
}
