import { beforeEach, expect, it, vi } from 'vitest';
import type { NeedsKind } from '@credalent/ops';
import type { OperatorBell } from '@/server/operator';
import { firstOfEach } from '../domain/bell.ts';
import { openBell, setBellEmail } from './bell.ts';

// AIV-P2-230: the bell's rows in words. Synthetic company and ids.
const platformOperator = vi.fn(async () => ({}));
const openOperatorBell = vi.fn<() => Promise<OperatorBell>>();
const setOperatorBellEmail = vi.fn(async (_on: boolean) => {});
vi.mock('@/server/operator', () => ({
  platformOperator: () => platformOperator(),
  openOperatorBell: () => openOperatorBell(),
  setOperatorBellEmail: (on: boolean) => setOperatorBellEmail(on),
}));

const now = new Date('2027-01-05T08:00:00Z');
const at = new Date('2027-01-05T07:15:00Z');
const need = (kind: NeedsKind, id: string, fields: object = {}) => ({
  kind,
  id,
  at,
  workspaceId: 'w',
  company: 'Demo Hiring Co',
  count: 1,
  urgentAt: null,
  ...fields,
});
beforeEach(() => {
  openOperatorBell.mockResolvedValue({
    needs: [
      need('approval', 'w'),
      need('support', 'r1', { number: 'CR-1048' }),
      need('support', 'r2', { number: 'CR-1049', workspaceId: null, company: null, candidateEnding: '551' }),
      need('support', 'r3', { company: null }),
      need('skills', 'skills', { workspaceId: null, company: null, count: 3 }),
    ],
    news: [
      { kind: 'team', what: 'joined', at, workspaceId: null, company: null },
      {
        kind: 'subscription',
        what: 'subscription_ended',
        at: new Date(at.getTime() + 60_000),
        workspaceId: 'w',
        company: 'Demo Hiring Co',
      },
    ],
    more: { support: 2 },
    waiting: 7,
    approvals: 2,
    failed: ['listing'],
    seenAt: at,
    email: true,
    now,
  });
});

it('says what each row is, whose, how old and where it leads', async () => {
  const bell = await openBell();
  expect(bell.needs.map(({ title, line, href, age }) => [title, line, href, age])).toEqual([
    ['A workspace waits for approval', 'Demo Hiring Co', '/ops/approvals', '45 min'],
    ['A support request needs you', 'CR-1048 · Demo Hiring Co', '/ops/support/r1', '45 min'],
    ['A support request needs you', 'CR-1049 · Candidate, ending …551', '/ops/support/r2', '45 min'],
    ['A support request needs you', 'Company not found', '/ops/support/r3', '45 min'],
    ['3 proposed skills to review', null, '/ops/master-data/skills/review', '45 min'],
  ]);
  expect(bell.news.map(({ title, line, href, isNew }) => [title, line, href, isNew])).toEqual([
    ['A person joined the team', null, '/ops/team', false],
    ['A subscription was ended', 'Demo Hiring Co', '/ops/workspaces/w/subscription', true],
  ]);
  expect(bell.more).toEqual([{ kind: 'support', count: 2, href: '/ops/support' }]);
  expect(bell.unread).toEqual(['Flagged job listings could not be read']);
});

it('marks everything new for a person who never opened it', async () => {
  openOperatorBell.mockResolvedValue({ ...(await openOperatorBell()), seenAt: null });
  expect((await openBell()).news.map((n) => n.isNew)).toEqual([true, true]);
});

it('lists five of a kind and counts the rest', () => {
  const items = [...Array.from({ length: 7 }, (_, i) => need('listing', `${i}`)), need('approval', 'w')];
  const { shown, more } = firstOfEach(items);
  expect(shown.map((i) => i.id)).toEqual(['0', '1', '2', '3', '4', 'w']);
  expect(more).toEqual({ listing: 2 });
});

it('changes the email switch only for a real yes or no, and says when it was not saved', async () => {
  expect(await setBellEmail('no' as never)).toEqual({ ok: false });
  expect(setOperatorBellEmail).not.toHaveBeenCalled();
  expect(await setBellEmail(false)).toEqual({ ok: true });
  setOperatorBellEmail.mockRejectedValueOnce(new Error('down'));
  expect(await setBellEmail(true)).toEqual({ ok: false });
});
