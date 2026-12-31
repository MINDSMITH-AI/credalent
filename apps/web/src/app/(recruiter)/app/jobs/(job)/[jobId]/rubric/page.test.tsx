import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RubricPage from './page.tsx';
import { RubricEditable } from './RubricEditable.tsx';

// AIV-P1-781: what the scoring guide page hands the browser of a hiring owner on an agency client's job. Synthetic only.
const JOB = '0190d4a2-0000-7000-8000-000000000781';
const fake = vi.hoisted(() => ({ role: 'hiring_owner', title: '', workspace: '' }));
const job = () => ({
  id: JOB,
  jobType: 'ai_llm_engineering',
  title: fake.title,
  description: 'Synthetic.',
  clientId: '0190d4a2-0000-7000-8000-0000000007c1',
  stage: 'defining_rubric',
  hiringOwnerUserId: 'u1',
  hiddenFromCandidates: false,
  published: false,
  publicDescriptor: null,
  payBand: null,
  location: null,
  seniority: null,
  contract: null,
  workPattern: null,
  applicationsOpenOn: null,
  applicationsCloseOn: null,
});
vi.mock('./RubricEditable.tsx', () => ({ RubricEditable: () => null }));
vi.mock('../metadata.ts', () => ({ jobPageMetadata: () => undefined }));
// As loadJobHeader answers a hiring owner: they may not list clients, so no client name.
vi.mock('../loadJob.ts', () => ({ loadJob: async () => ({ header: { job: job() }, client: null }) }));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({ getUser: async () => null }) }));
vi.mock('@/server/notifications', () => ({ outboundOn: () => true }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({
    getWorkspace: async () => ({ name: fake.workspace }),
    clientName: async (_ctx: object, of: { clientId: string | null }) => (of.clientId ? 'Falcon Pay' : null),
  }),
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn({ role: fake.role, userId: 'u1' }) }),
}));
vi.mock('@/server/jobs', () => ({
  getCatalogue: () => ({
    getPublishedCatalogue: async () => (await import('@/test/catalogue-v1.ts')).CATALOGUE_V1,
  }),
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
        competencies: [{ name: 'API design', evidenceExpected: 'A public API', levelNeeded: 3 }],
      },
    ],
    competencyGuidesFor: async () => [],
    listRubricSkills: async () => [],
    previewSkillUpgrade: async () => null,
    getJob: async () => job(),
  }),
}));

const editable = (node: ReactNode): ReactElement<{ listing: unknown }> | undefined =>
  Array.isArray(node)
    ? node.map(editable).find(Boolean)
    : isValidElement<{ listing: unknown; children?: ReactNode }>(node)
      ? node.type === RubricEditable
        ? node
        : editable(node.props.children)
      : undefined;
const propsSent = async () =>
  editable(await RubricPage({ params: Promise.resolve({ jobId: JOB }), searchParams: Promise.resolve({}) }))?.props;

beforeEach(() => Object.assign(fake, { title: 'Platform Engineer', workspace: 'Gulf Talent Partners' }));

describe('Scenario: Approval says the job goes public, to a hiring owner on a client’s job (F77)', () => {
  // SAFETY: mutation check: `client` read with server/workspace.ts's recruiters-only clientName (null here) -> this test failed
  it('says nothing of the Jobs page when the title names the client, and that it goes public when nothing does', async () => {
    expect((await propsSent())?.listing).toEqual({ place: 'goesPublic', from: null });
    fake.title = 'Falcon Pay lead';
    expect(await propsSent()).toMatchObject({ listing: null, approver: 'owner', canEdit: false });
  });

  // The agency's own name holds the client's, so the rule used the name while no text of the job says it.
  // SAFETY: mutation check: `client` returned by loadRubric and passed to RubricEditable -> this test failed
  it('never hands them the client’s name', async () => {
    fake.workspace = 'Falcon Pay Recruiting';
    const props = await propsSent();
    expect(props?.listing).toBeNull();
    expect(JSON.stringify(props)).not.toContain('Falcon Pay');
  });
});
