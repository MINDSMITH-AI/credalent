import { createHash } from 'node:crypto';

/**
 * The cause of an email about an interview's slot (AIV-P2-090, AIV-P2-091): a uuid (version 8) from the interview and
 * its time, so the same slot always has the same cause, and `notifications.message_interview_invitation_key` queues
 * the candidate's invitation once per slot. A moved interview's slot counts its moves (AIV-P1-310): moved away and back,
 * the candidate can be invited again.
 */
export function slotId({ id, timesMoved }: { id: string; timesMoved: number }, scheduledAt: Date): string {
  const slot = [id, scheduledAt.toISOString(), ...(timesMoved ? [timesMoved] : [])].join('|');
  const h = createHash('sha256').update(slot).digest('hex');
  const variant = ((Number.parseInt(h.charAt(16), 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
