import { describe, expect, it } from 'vitest';
import { asOf, hoursFrom, isOpen, supportReasonSchema, type SupportAccess } from './supportAccess.ts';

// AIV-P5-060: the clock's part of the life cycle. The rest (who may take which step) is proven on PostgreSQL.
const asked = new Date('2026-11-21T05:12:00.000Z');
const access: SupportAccess = {
  id: 'a',
  workspaceId: 'w',
  operatorId: 'pia',
  reason: 'Ticket 4418',
  supportRequestId: null,
  status: 'approved',
  requestedAt: asked,
  expiresAt: hoursFrom(asked),
  answeredBy: 'omar',
  answeredAt: asked,
  endedBy: null,
  endedAt: null,
};

describe('support access over time', () => {
  it('lasts 24 hours: open one millisecond before its end, over at it', () => {
    expect(access.expiresAt).toEqual(new Date('2026-11-22T05:12:00.000Z'));
    expect(isOpen(access, new Date(access.expiresAt.getTime() - 1))).toBe(true);
    expect(isOpen(access, access.expiresAt)).toBe(false);
  });

  it('reads an unwritten end as ended, and an unanswered request as lapsed', () => {
    const later = new Date('2026-11-23T00:00:00.000Z');
    expect(asOf(access, later)).toMatchObject({ status: 'ended', endedBy: null, endedAt: access.expiresAt });
    expect(asOf({ ...access, status: 'requested' }, later).status).toBe('lapsed');
    expect(asOf({ ...access, status: 'refused' }, later).status).toBe('refused');
    expect(asOf(access, asked)).toBe(access);
  });

  it('needs a reason of 1 to 500 characters', () => {
    expect(supportReasonSchema.safeParse('   ').success).toBe(false);
    expect(supportReasonSchema.safeParse('x'.repeat(501)).success).toBe(false);
  });
});
