import { describe, expect, it } from 'vitest';
import { canAccept, canUndo, undoEnds, undoOpen, type HandOver } from './handOver.ts';
import type { Member, Role } from './workspace.ts';

const member = (userId: string, role: Role, status: Member['status'] = 'active'): Member => ({
  userId,
  workspaceId: 'w',
  role,
  status,
  title: null,
});
const asked: HandOver = { fromUserId: 'ayesha', toUserId: 'yara', status: 'asked', acceptedAt: null };
const accepted: HandOver = { ...asked, status: 'accepted', acceptedAt: new Date('2026-12-01T10:00:00Z') };
const before = [member('ayesha', 'owner'), member('yara', 'admin'), member('lina', 'recruiter')];
const after = [member('ayesha', 'admin'), member('yara', 'owner'), member('omar', 'admin')];

// AIV-P2-206 (ADR-029 point 10).
describe('canAccept', () => {
  it('only the admin who was asked may say yes', () => {
    expect(canAccept(asked, before, 'yara')).toBe(true);
    expect(canAccept(asked, before, 'lina')).toBe(false);
    expect(canAccept(asked, before, 'ayesha')).toBe(false);
    expect(canAccept(null, before, 'yara')).toBe(false);
  });

  // SAFETY: mutation check: removed the `=== 'admin'` test of the asked person from canAccept -> the demoted and removed rows failed
  it.each<[string, Member[]]>([
    ['was demoted', [member('ayesha', 'owner'), member('yara', 'recruiter')]],
    ['was removed', [member('ayesha', 'owner'), member('yara', 'admin', 'removed')]],
    ['is asked by someone who is no longer the owner', [member('ayesha', 'admin'), member('yara', 'admin')]],
  ])('not when the asked admin %s', (_label, members) => {
    expect(canAccept(asked, members, 'yara')).toBe(false);
  });

  it('not for a request that ended or was already accepted', () => {
    expect(canAccept({ ...asked, status: 'ended' }, before, 'yara')).toBe(false);
    expect(canAccept(accepted, before, 'yara')).toBe(false);
  });
});

describe('canUndo', () => {
  // SAFETY: mutation check: removed `now < undoEnds(...)` from canUndo -> the day-8 row failed
  it.each<[string, string, boolean]>([
    ['the same day', '2026-12-01T10:00:01Z', true],
    ['on day 7', '2026-12-08T09:59:59Z', true],
    ['on day 8', '2026-12-08T10:00:00Z', false],
    ['a month later', '2027-01-01T10:00:00Z', false],
  ])('the old owner %s: %s', (_label, now, allowed) => {
    expect(canUndo(accepted, after, 'ayesha', new Date(now))).toBe(allowed);
  });

  it('nobody else, and not once either of the two has changed role or left', () => {
    const now = new Date('2026-12-02T10:00:00Z');
    expect(canUndo(accepted, after, 'omar', now)).toBe(false);
    expect(canUndo(accepted, after, 'yara', now)).toBe(false);
    expect(canUndo(accepted, [member('ayesha', 'recruiter'), member('yara', 'owner')], 'ayesha', now)).toBe(false);
    expect(canUndo(accepted, [member('ayesha', 'admin'), member('yara', 'admin')], 'ayesha', now)).toBe(false);
    expect(canUndo(asked, before, 'ayesha', now)).toBe(false);
  });

  // The undo is open for anyone asking, not only the old owner: it is what stops a new request and a demotion.
  it('undoOpen: for the 7 days, while the two hold their roles; never for a request not yet accepted', () => {
    expect(undoOpen(accepted, after, new Date('2026-12-08T09:59:59Z'))).toBe(true);
    expect(undoOpen(accepted, after, new Date('2026-12-08T10:00:00Z'))).toBe(false);
    expect(
      undoOpen(accepted, [member('ayesha', 'recruiter'), member('yara', 'owner')], new Date('2026-12-02T10:00:00Z')),
    ).toBe(false);
    expect(undoOpen(asked, before, new Date('2026-12-02T10:00:00Z'))).toBe(false);
    expect(undoOpen(null, before, new Date('2026-12-02T10:00:00Z'))).toBe(false);
  });

  it('ends exactly 7 days after the hand-over', () => {
    expect(undoEnds(new Date('2026-12-01T10:00:00Z')).toISOString()).toBe('2026-12-08T10:00:00.000Z');
  });
});
