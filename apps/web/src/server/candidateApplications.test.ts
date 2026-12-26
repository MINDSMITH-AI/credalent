import type { MyApplication } from '@credalent/candidate-accounts';
import { describe, expect, it, vi } from 'vitest';
import { getLinkedApplications, getMyApplications } from './candidateApplications.ts';

// AIV-P2-193: the layout's bell reads the applications before the page claims the guest ones.
const stored = vi.hoisted(() => [] as { view: { id: string } }[]);
// React memoises `cache` only inside a server render; memoise as it does there.
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  cache: <T>(read: (key: string) => T) => {
    const seen = new Map<string, T>();
    return (key: string) => seen.get(key) ?? seen.set(key, read(key)).get(key);
  },
}));
vi.mock('@credalent/candidate-accounts/composition', async (original) => ({
  ...(await original<object>()),
  readLinkedApplications: async () => [...stored],
  listMyApplications: async () => stored.map(({ view }) => view),
}));
vi.mock('./candidateAccounts', () => ({ getCandidateAccounts: () => ({}) }));

describe('My applications and the header bell', () => {
  // SAFETY: mutation check: getMyApplications made to read through the cached getLinkedApplications -> this test failed
  it('Scenario: applications claimed after the bell read are listed at once', async () => {
    await getLinkedApplications('account');
    stored.push({ view: { id: 'claimed' } });
    expect((await getMyApplications('account')).map(({ id }: MyApplication) => id)).toEqual(['claimed']);
  });
});
