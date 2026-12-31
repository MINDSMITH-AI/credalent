import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRubric } from './loadRubric.ts';

// AIV-P1-725: a closed job's scoring guide is read only until the job is reopened. The jobs module is replaced; its own
// refusals are proven against PostgreSQL in tests/integration/src/audit-trail-pilot.test.ts.
const JOB = '0190d4a2-0000-7000-8000-000000000725';
const fake = vi.hoisted(() => ({ stage: 'decision', role: 'recruiter' }));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({ getUser: async () => null }) }));
vi.mock('@/server/notifications', () => ({ outboundOn: () => true }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ getWorkspace: async () => ({ name: 'Demo Hiring Co' }), clientName: async () => null }),
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn({ role: fake.role, userId: 'u1' }) }),
}));
vi.mock('@/server/jobs', () => ({
  getLibrary: () => ({ getLibrary: async () => ({ skills: [] }) }),
  getJobs: () => ({
    listRubricVersions: async () => [
      {
        id: 'v1',
        version: 1,
        status: 'awaiting_approval',
        revision: 0,
        successStatement: '',
        changeNote: null,
        returnNote: null,
        approvedBy: null,
        approvedAt: null,
        competencies: [],
      },
    ],
    competencyGuidesFor: async () => [],
    listRubricSkills: async () => [],
    previewSkillUpgrade: async () => null,
    getJob: async () => ({
      id: JOB,
      stage: fake.stage,
      hiringOwnerUserId: 'u1',
      title: 'QA Engineer',
      description: '',
    }),
  }),
}));

beforeEach(() => {
  fake.stage = 'decision';
});

describe('Scenario: A closed job does not offer the rubric edit and approve actions', () => {
  // SAFETY: mutation check: dropped `open` from canEdit and approver in loadRubric -> all three rows failed
  it.each([
    ['admin', true],
    ['recruiter', true],
    ['hiring_owner', false],
  ])('a %s edits and approves it only while the job is open', async (role, edits) => {
    fake.role = role;
    const open = await loadRubric(JOB);
    expect(open?.canEdit).toBe(edits);
    expect(open?.approver).not.toBeNull();
    fake.stage = 'closed';
    expect(await loadRubric(JOB)).toMatchObject({ canEdit: false, approver: null, codeReading: null });
  });
});
