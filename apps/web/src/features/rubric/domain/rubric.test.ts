import type { Rubric } from '@credalent/jobs';
import { describe, expect, it } from 'vitest';
import {
  approverView,
  canSave,
  decisionPanel,
  listingOnApproval,
  newCompetency,
  reviewLink,
  reviewPath,
  rubricView,
  skillIssue,
  weightsTotal,
} from './rubric.ts';

const HEAD = 'head-id';
const at = new Date('2026-11-12T08:00:00.000Z');
const version = (n: number, status: Rubric['status'], more: Partial<Rubric> = {}): Rubric =>
  ({
    version: n,
    status,
    successStatement: `v${n}`,
    changeNote: null,
    approvedBy: null,
    approvedAt: null,
    competencies: [],
    ...more,
  }) as Rubric;

const named = (weightPercent: number) => ({ ...newCompetency(), name: 'Delivery', weightPercent });

describe('Rubric page view (AIV-P1-012)', () => {
  it('shows the approved version; a superseded version carries the change that replaced it', () => {
    const view = rubricView(
      [
        version(3, 'draft', { changeNote: 'Cost and reliability raised from 15% to 20%.' }),
        version(2, 'approved', {
          approvedBy: HEAD,
          approvedAt: at,
          changeNote: 'Product judgement raised from 10% to 15%; Arabic NLP changed to desirable.',
        }),
        version(1, 'superseded', { approvedBy: HEAD, approvedAt: at }),
      ],
      new Map([[HEAD, 'Head of Engineering']]),
    );
    expect(view.shown?.successStatement).toBe('v2');
    expect(view.history).toEqual([
      { version: 3, status: 'draft', approved: null, note: 'Cost and reliability raised from 15% to 20%.' },
      { version: 2, status: 'approved', approved: { by: 'Head of Engineering', at }, note: null },
      {
        version: 1,
        status: 'superseded',
        approved: null,
        note: 'Product judgement raised from 10% to 15%; Arabic NLP changed to desirable.',
      },
    ]);
  });

  it('a returned version in between: the superseded one shows the note of the version that was approved', () => {
    const history = rubricView(
      [
        version(3, 'approved', { approvedBy: HEAD, approvedAt: at, changeNote: 'Cost and reliability raised.' }),
        version(2, 'returned', { changeNote: 'Python lowered.' }),
        version(1, 'superseded', { approvedBy: HEAD, approvedAt: at }),
      ],
      new Map(),
    ).history;
    expect(history.map((h) => h.note)).toEqual([null, 'Python lowered.', 'Cost and reliability raised.']);
    // An approver whose name cannot be read is left out, never shown as an empty name.
    expect(history[0]?.approved).toEqual({ by: null, at });
  });

  it('with none approved, shows the latest draft; with no versions, nothing', () => {
    expect(rubricView([version(1, 'draft')], new Map()).shown?.version).toBe(1);
    expect(rubricView([], new Map())).toEqual({
      shown: null,
      history: [],
      edit: null,
      review: null,
      approvable: null,
      approvedCompetencies: 0,
      guides: {},
      skills: {},
      skillOptions: [],
      upgrade: null,
    });
  });

  // AIV-P1-560: the skills of a version are what it was saved with; an approved one shows its snapshot.
  it("carries each version's required skills, with what it is pinned to", () => {
    const view = rubricView(
      [version(2, 'approved', { id: 'v2' })],
      new Map(),
      {},
      {
        versions: [
          {
            versionId: 'v2',
            catalogueVersion: 4,
            libraryRevision: 7,
            skills: [
              {
                skillKey: 'vector_search',
                source: 'platform',
                competencies: ['Retrieval design'],
                levelNeeded: 4,
                type: 'mandatory',
                weightPercent: null,
                name: 'Vector search',
                category: 'technical',
                levelText: 'L4',
                pinned: true,
              },
            ],
          },
        ],
      },
    );
    expect(view.skills?.[2]).toMatchObject({
      catalogueVersion: 4,
      libraryRevision: 7,
      rows: [{ name: 'Vector search' }],
    });
    expect(view.edit?.skills?.[0]?.skillKey).toBe('vector_search');
  });

  // ADR-014: the open draft or returned version is what a recruiter approves; a version sent for approval is `review`.
  it('the open draft or returned version is approvable; a version awaiting approval is the review instead', () => {
    const draft = rubricView([version(1, 'draft', { id: 'v1' })], new Map());
    expect(draft.approvable?.versionId).toBe('v1');
    expect(draft.review).toBeNull();
    expect(rubricView([version(2, 'returned', { id: 'v2' })], new Map()).approvable?.versionId).toBe('v2');
    const sent = rubricView([version(1, 'awaiting_approval', { id: 'v1' })], new Map());
    expect(sent.approvable).toBeNull();
    expect(sent.review?.versionId).toBe('v1');
    expect(rubricView([version(1, 'approved')], new Map()).approvable).toBeNull();
  });

  it('edit mode opens the open version, so a second editor resumes it, or else the approved one (AIV-P1-013)', () => {
    const approved = version(2, 'approved', { id: 'v2', revision: 0 });
    expect(rubricView([approved], new Map()).edit?.base).toEqual({ versionId: 'v2', revision: 0 });
    const open = version(3, 'awaiting_approval', { id: 'v3', revision: 4 });
    expect(rubricView([open, approved], new Map()).edit?.base).toEqual({ versionId: 'v3', revision: 4 });
  });

  it('the version awaiting approval is what the approver reviews, with what changed since the approved one (AIV-P1-014)', () => {
    const approved = version(2, 'approved', { id: 'v2', approvedBy: HEAD, approvedAt: at, successStatement: 'old' });
    const awaiting = version(3, 'awaiting_approval', {
      id: 'v3',
      revision: 2,
      changeNote: 'Arabic NLP changed to desirable.',
    });
    const view = rubricView([awaiting, approved], new Map());
    expect(view.review).toMatchObject({ versionId: 'v3', revision: 2, version: 3, approvedVersion: 2 });
    // The recruiter keeps reading the approved version; the approver reads the one they decide on.
    expect(view.shown?.version).toBe(2);
    expect(approverView(view, null).rubric.shown?.version).toBe(3);
    expect(rubricView([version(3, 'draft'), approved], new Map()).review).toBeNull();
  });

  it('Scenario: Approving an outdated version is refused: an older link than the copy awaiting approval is outdated', () => {
    const view = rubricView([version(3, 'awaiting_approval', { id: 'v3', revision: 2 })], new Map());
    expect(approverView(view, { versionId: 'v3', revision: 2 }).outdatedLink).toBe(false);
    expect(approverView(view, { versionId: 'v3', revision: 1 }).outdatedLink).toBe(true);
    expect(approverView(view, { versionId: 'v2', revision: 2 }).outdatedLink).toBe(true);
    expect(approverView(view, null).outdatedLink).toBe(false);
  });

  it('the approval link carries opaque ids only, and a malformed one is ignored', () => {
    const versionId = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    const path = reviewPath('job', { versionId, revision: 3 });
    expect(path).toBe(`/app/jobs/job/rubric?version=${versionId}&revision=3`);
    expect(reviewLink(Object.fromEntries(new URL(path, 'https://credalent.example').searchParams))).toEqual({
      versionId,
      revision: 3,
    });
    expect(reviewLink({ version: 'x', revision: '1' })).toBeNull();
    expect(reviewLink({})).toBeNull();
  });

  it("a returned version shows the hiring owner's note", () => {
    const [entry] = rubricView(
      [version(2, 'returned', { returnNote: 'Arabic NLP should be desirable' })],
      new Map(),
    ).history;
    expect(entry?.returnNote).toBe('Arabic NLP should be desirable');
  });

  it('saving needs weights totalling 100, each 1 to 100, and every competency named', () => {
    expect(canSave([named(60), named(40)])).toBe(true);
    expect(canSave([named(60), named(35)])).toBe(false);
    expect(canSave([named(100), { ...named(0) }])).toBe(false);
    expect(canSave([named(60), { ...named(40), name: ' ' }])).toBe(false);
    expect(canSave([])).toBe(false);
  });

  it('totals the weights', () => {
    expect(weightsTotal([25, 20, 15, 15, 10, 15].map((weightPercent) => ({ weightPercent })))).toBe(100);
  });
});

// AIV-P1-083 (ADR-014): what the approval panel offers, per approver and version, matching the jobs module's rule.
describe('decisionPanel', () => {
  const draft = rubricView([version(1, 'draft', { id: 'd' })], new Map());
  const sent = rubricView([version(1, 'awaiting_approval', { id: 's' })], new Map());

  // SAFETY: mutation check: offered the draft to approvers who cannot edit (dropped `canEdit`) -> this test failed
  // SAFETY: mutation check: `review = rubric.review` only (no panel for a recruiter's own draft) -> this test failed
  it.each([
    ['admin or recruiter, draft, job has an owner', draft, 'recruiter', true, true, 'd', false, true, false],
    ['admin or recruiter, draft, no owner', draft, 'recruiter', true, false, 'd', false, false, false],
    ['admin who is the named owner, draft', draft, 'owner', true, true, 'd', false, true, false],
    ['hiring owner, draft never sent', draft, 'owner', false, true, null, false, false, false],
    ['hiring owner, version sent to them', sent, 'owner', false, true, 's', true, false, false],
    ['recruiter, version they sent', sent, 'recruiter', true, true, 's', false, false, true],
    ['no approver', draft, null, true, true, null, false, false, false],
  ] as const)('%s', (_, rubric, approver, canEdit, owner, versionId, canReturn, canSend, withOwner) => {
    const panel = decisionPanel(rubric, approver, canEdit, owner);
    expect([panel.review?.versionId ?? null, panel.canReturn, panel.canSend, panel.withOwner]).toEqual([
      versionId,
      canReturn,
      canSend,
      withOwner,
    ]);
  });
});

// AIV-P1-560: what the editor refuses before the jobs module does (it checks the same rules again).
const skill = (weightPercent: number | null, competencies = ['Retrieval design']) => ({
  weightPercent,
  competencies,
});

describe('skillIssue', () => {
  const comps = [{ name: 'Retrieval design' }, { name: 'Cost and reliability' }];
  it('allows none, unweighted skills and weights totalling 100', () => {
    expect(skillIssue([], comps)).toBeNull();
    expect(skillIssue([skill(null), skill(null)], comps)).toBeNull();
    expect(skillIssue([skill(50), skill(30), skill(20)], comps)).toBeNull();
  });
  it('refuses 60, 30 and 20, weights on some only, and a skill under no competency of the rubric', () => {
    expect(skillIssue([skill(60), skill(30), skill(20)], comps)).toBe('weights');
    expect(skillIssue([skill(100), skill(null)], comps)).toBe('mixed');
    expect(skillIssue([skill(null, [])], comps)).toBe('competency');
    expect(skillIssue([skill(null, ['Removed one'])], comps)).toBe('competency');
  });
});

// AIV-P1-781 (F77): the preview says what the jobs module's automatic listing will do.
describe('listingOnApproval', () => {
  const job = {
    stage: 'defining_rubric' as const,
    hiddenFromCandidates: false,
    published: false,
    applicationsCloseOn: null,
    title: 'Platform Engineer',
    location: 'Dubai',
  };
  const o = { autoListing: true, today: '2026-12-31', client: null, competencies: [{ name: 'API design' }] };

  it('an open job goes public, on its close day too; one already listed stays', () => {
    expect(listingOnApproval(job, o)).toBe('goesPublic');
    expect(listingOnApproval({ ...job, applicationsCloseOn: '2026-12-31' }, o)).toBe('goesPublic');
    expect(listingOnApproval({ ...job, published: true }, o)).toBe('staysPublic');
    expect(listingOnApproval(job, { ...o, client: 'Falcon Pay' })).toBe('goesPublic');
  });

  it.each([
    ['closed', { ...job, stage: 'closed' as const }, o],
    ['hidden', { ...job, hiddenFromCandidates: true }, o],
    ['past its close day', { ...job, applicationsCloseOn: '2026-12-30' }, o],
    ['in the pilot', job, { ...o, autoListing: false }],
    ['named after its client', { ...job, title: 'Engineer at FALCON PAY' }, { ...o, client: 'Falcon Pay' }],
  ])('says nothing for a job %s', (_case, which, options) => expect(listingOnApproval(which, options)).toBeNull());
});
