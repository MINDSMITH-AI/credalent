import type { WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { loadJoin } from './loadJoin.ts';
import { loadPerson } from './loadPerson.ts';

// AIV-P1-788: the join-request card and a person's page offer no closed job. Synthetic cast only.
const JOBS = [
  { id: 'open', title: 'QA Automation Engineer', stage: 'screening', clientId: null },
  { id: 'closed', title: 'Data Platform Engineer', stage: 'closed', clientId: null },
  { id: 'closed-theirs', title: 'Engineering Manager', stage: 'closed', clientId: null },
];
const now = new Date('2026-12-31T08:00:00Z');
const workspaces = {
  authorize: async () => {},
  getJoin: async () => ({
    domain: 'meridian.example',
    requests: [{ id: 'r1', userId: 'yara', askedAt: now, before: false }],
  }),
  getWorkspace: async () => ({ type: 'in_house' }),
  getTeamMember: async () => ({ userId: 'yara', role: 'interviewer', status: 'active', since: now }),
  listJobGrants: async () => [{ userId: 'yara', jobId: 'closed-theirs', clientId: null }],
  listMembers: async () => [],
  whoMayHold: async () => () => false,
  getHandOver: async () => ({ handOver: null }),
};
const yara = { id: 'yara', email: 'yara.r@example.com', displayName: 'Yara R' };
vi.mock('@/server/workspace', () => ({ getWorkspaces: () => workspaces, workspaceTimeZone: async () => 'Asia/Dubai' }));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({ getUsers: async () => new Map([['yara', yara]]) }) }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ listJobs: async () => JOBS }) }));
vi.mock('@/server/clock', () => ({ clock: () => now }));
vi.mock('@/server/operator', () => ({ getAudit: () => ({ listByActor: async () => [] }) }));
vi.mock('./openWork.ts', () => ({ openWorkOf: async () => [] }));

const ctx = { userId: 'ayesha', workspaceId: 'w1', role: 'admin', tx: {} } as unknown as WorkspaceContext;

describe('closed jobs are not offered', () => {
  it('on the join-request card', async () => {
    expect((await loadJoin(ctx)).jobs).toEqual([{ value: 'open', label: 'QA Automation Engineer' }]);
  });

  it('on a person’s page, except one they already have, which a save must not take away', async () => {
    expect((await loadPerson(ctx, 'yara'))?.jobs.map((j) => j.value)).toEqual(['open', 'closed-theirs']);
  });
});
