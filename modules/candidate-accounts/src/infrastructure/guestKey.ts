import { createHash } from 'node:crypto';

/**
 * Where a guest's applications wait for their account (AIV-P3-009): a UUID (version 8) derived from the email, the same
 * for every spelling identity treats as one address, and never an identity user's id (version 7).
 */
export function guestKey(email: string): string {
  const bytes = createHash('sha256').update(`guest-application:${email.trim().toLowerCase()}`).digest().subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x80, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
  return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
