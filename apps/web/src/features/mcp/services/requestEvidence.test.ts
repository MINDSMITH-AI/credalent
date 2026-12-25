import { EvidenceError } from '@credalent/evidence';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { McpRefusal, personStep } from '@/server/mcp';
import { requestEvidence } from './requestEvidence.ts';

// AIV-P1-235: request_evidence through the real `mcpWriteTool` guard. The modules are stand-ins (the confirmations a
// map); the send’s single use, its email in the transaction and the `evidence_request.sent` entry with `via: connector`
// run on PostgreSQL in tests/integration/src/evidence-requests.test.ts ("From the assistant"). Synthetic cast (personas.md).
const AYESHA = '0190d4a2-0000-7000-8000-00000000e250';
const MERIDIAN = '0190d4a2-0000-7000-8000-00000000c250';
const JOB = '0190d4a2-0000-7000-9000-000000002501';
const SARA = '0190d4a2-0000-7000-9000-0000000025aa';
const REQUEST = '0190d4a2-0000-7000-9000-000000002570';
const ORIGIN = 'https://app.credalent.example';
const PROFILE = `${ORIGIN}/app/candidates/${SARA}?job=${JOB}`;
const UNCONFIRMED = 'This preview has expired or changed. Ask me to prepare it again.';
const QUOTES = `This message repeats the candidate’s own words, which Credalent does not show here. Read and send it in Credalent: ${PROFILE}`;
const REFUSED = 'You do not have access to this. Ask your workspace admin.';
const EMAIL_OFF = 'Email is off for this workspace. Open the request in Credalent to copy the candidate’s link:';

const ctx = { userId: AYESHA, workspaceId: MERIDIAN, role: 'recruiter' as string, tx: {} };
const caller = {
  userId: AYESHA,
  grantId: 'grant-1',
  workspaceChosen: false,
  workspaceId: null,
  scope: 'write' as const,
  client: 'Claude' as const,
};

const confirmations = vi.hoisted(
  () =>
    new Map<string, { userId: string; tool: string; input: string; used: boolean; forPerson: object | undefined }>(),
);
const draft = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const workspaces = vi.hoisted(() => ({
  activeWorkspace: async () => '0190d4a2-0000-7000-8000-00000000c250',
  listMyWorkspaces: async () => [
    { id: '0190d4a2-0000-7000-8000-00000000c250', name: 'Meridian Talent', status: 'active' },
  ],
  withWorkspace: vi.fn(),
  authorize: vi.fn(),
  getSettings: vi.fn(),
  getWorkspace: async () => ({ name: 'Meridian Talent' }),
  prepareConfirmation: vi.fn(),
  readConfirmation: vi.fn(),
  useConfirmation: vi.fn(),
}));
const evidence = vi.hoisted(() => ({
  getOpenRequest: vi.fn(),
  createDraftRequest: vi.fn(),
  draftRequestMessage: vi.fn(),
  saveRequestMessage: vi.fn(),
  listEvidenceForCandidate: vi.fn(),
  sendRequests: vi.fn(),
}));
const fake = vi.hoisted(() => ({
  outbound: true,
  queueEmail: vi.fn(),
  person: vi.fn(),
  applicants: vi.fn(),
  record: vi.fn(async () => undefined),
}));
// The plan has every feature here; the guards have their own tests (server/features.test.ts).
vi.mock('@/server/features', () => ({
  featureLock: async () => null,
  featureState: async () => ({ lock: null }),
  linkedWorkspaceHas: async () => true,
}));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => workspaces,
  workspaceTimeZone: async () => 'Asia/Dubai',
}));
vi.mock('@/server/operator', () => ({ getAudit: () => ({ record: fake.record }) }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => evidence }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.applicants }) }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ getJob: async () => ({ id: JOB, clientId: null, title: 'Senior AI Engineer' }) }),
  getApprovedRubricReads: () => ({
    approvedRubric: async () => ({ id: 'rv1', competencies: [{ id: 'c1', name: 'Evaluation design' }] }),
  }),
}));
// AIV-P1-296: the recipient is the first of `contactEmails` (her own, then a merged record’s); `fake.person`'s emails
// stand for that list, and her own record is never read for an address.
vi.mock('@/server/people', () => ({
  getCandidates: () => ({ contactEmails: async () => ((await fake.person()) as { emails: string[] }).emails }),
}));
vi.mock('@/server/notifications', () => ({
  getNotifications: () =>
    fake.outbound
      ? {
          origin: 'https://app.credalent.example',
          notifications: { queueEmail: fake.queueEmail, deleteUrl: () => 'https://credalent.example/l/delete/tok' },
        }
      : null,
  senderFor: async () => ({ name: 'Ayesha Perera', shortName: 'Ayesha', email: 'ayesha@example.com', workspace: 'M' }),
}));
vi.mock('@/server/oauth', () => ({
  getOAuth: () => ({ bindWorkspace: async () => true }),
  oauthServer: () => ({ issuer: 'https://app.credalent.example' }),
}));
vi.mock('@/server/env', () => ({ env: () => ({}) }));

const input = { candidateId: SARA, jobId: JOB };
const call = (args: object) => requestEvidence.call(caller, args);
const text = (result: { content: unknown[] }) => (result.content[0] as { text: string }).text;
const confirmationOf = (result: { structuredContent?: unknown }) =>
  (result.structuredContent as { confirmationId?: string } | undefined)?.confirmationId;
// The member's click on the confirm page (AIV-P1-548): what it did, "stale", or the refusal's key.
const click = async (id: string | undefined) => {
  try {
    const step = await personStep([requestEvidence], ctx as unknown as WorkspaceContext, id ?? '', true);
    return step?.status === 'done' ? step.summary : step?.status;
  } catch (error) {
    if (error instanceof McpRefusal) return error.key;
    throw error;
  }
};
const LINK = `${ORIGIN}/app/connector/confirm/`;
const inCredalent = (id: string | undefined) => `Nothing is sent until you confirm it in Credalent: ${LINK}${id}`;
const onlyYou = (id: string | undefined) =>
  `Only you can confirm this, in Credalent: ${LINK}${id}. Nothing was sent or changed.`;

beforeEach(() => {
  vi.clearAllMocks();
  confirmations.clear();
  fake.outbound = true;
  ctx.role = 'recruiter';
  draft.value = {
    id: REQUEST,
    status: 'draft',
    message: null,
    items: [{ itemId: 'i1', claim: 'Designed the evaluation harness for the retrieval system', competencyId: 'c1' }],
    listedProfile: null,
    loginSourceId: null,
  };
  workspaces.withWorkspace.mockImplementation((_s: object, _id: string, fn: (c: object) => unknown) => fn({ ...ctx }));
  workspaces.authorize.mockImplementation(async (c: { role: string }) => {
    if (c.role !== 'admin' && c.role !== 'recruiter') throw new ForbiddenError();
  });
  workspaces.prepareConfirmation.mockImplementation(
    async (c: { userId: string }, tool: string, args: object, forPerson?: object) => {
      const id = `0190d4a2-0000-7000-a000-00000000000${confirmations.size}`;
      confirmations.set(id, { userId: c.userId, tool, input: JSON.stringify(args), used: false, forPerson });
      return id;
    },
  );
  workspaces.readConfirmation.mockImplementation(async (c: { userId: string }, id: string) => {
    const found = confirmations.get(id);
    if (!found?.forPerson || found.userId !== c.userId) return null;
    const matches = (args: object) => JSON.stringify(args) === found.input;
    return { ...found.forPerson, tool: found.tool, open: !found.used, matches };
  });
  workspaces.useConfirmation.mockImplementation(
    async (c: { userId: string }, id: string, tool: string, args: object) => {
      const found = confirmations.get(id);
      if (!found || found.used || found.userId !== c.userId || found.tool !== tool) return false;
      if (found.input !== JSON.stringify(args)) return false;
      found.used = true;
      return true;
    },
  );
  workspaces.getSettings.mockResolvedValue({
    connectorEnabled: true,
    evidenceFollowUpAfterDays: 2,
    evidenceFollowUpMax: 2,
  });
  evidence.listEvidenceForCandidate.mockResolvedValue([
    {
      id: 'i1',
      candidateId: SARA,
      source: { kind: 'cv', label: 'cv-1.pdf', capturedAt: new Date('2026-11-10T08:00:00Z') },
      excerpt: 'Designed the evaluation harness for the retrieval system',
      provenance: 'claim',
      strength: 'supporting',
      limit: 'A claim until a second source supports it.',
      competencies: [{ jobId: JOB, competencyId: 'c1', level: 4 }],
    },
  ]);
  fake.applicants.mockResolvedValue([{ applicationId: 'a1', personId: SARA, displayName: 'Sara Al Qahtani' }]);
  fake.person.mockResolvedValue({ id: SARA, emails: ['sara.al.qahtani@example.com'] });
  evidence.getOpenRequest.mockImplementation(async () => (draft.value.id ? draft.value : null));
  evidence.createDraftRequest.mockImplementation(async () => draft.value);
  evidence.draftRequestMessage.mockImplementation(async (inWorkspace: (work: (c: object) => unknown) => unknown) => {
    await inWorkspace(async () => null);
    return {
      request: draft.value,
      drafted: { phrases: ['the evaluation harness you described'], examples: ['a design note', 'a repository'] },
    };
  });
  evidence.saveRequestMessage.mockImplementation(async (_c: object, _id: string, message: string) => {
    draft.value = { ...draft.value, message };
  });
  evidence.sendRequests.mockImplementation(async () => {
    if (draft.value.status !== 'draft') throw new EvidenceError('request_status');
    draft.value = { ...draft.value, status: 'sent' };
    return [{ request: draft.value, portalToken: 'synthetic-portal-token' }];
  });
});

describe('Feature: Request missing evidence from the assistant, sent only on the member’s click', () => {
  // SAFETY: mutation check: the preview called sendRequests -> this test failed
  // SAFETY: mutation check: request_evidence's previewAudit answered the job or workspace subject -> this test failed
  it('the preview is audited against the candidate and the job, ids only, no name or message', async () => {
    fake.record.mockClear();
    await call(input);
    expect(fake.record).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'connector.tool_called',
        subject: { type: 'candidate', id: input.candidateId },
        after: { tool: 'request_evidence', client: 'Claude', phase: 'preview', jobId: input.jobId },
      }),
    );
    expect(JSON.stringify(fake.record.mock.calls)).not.toContain('Sara');
  });

  it('Scenario: The first call previews and sends nothing', async () => {
    const result = await call(input);
    expect(text(result)).toBe(
      [
        'Request evidence from Sara Al Qahtani for Senior AI Engineer. It asks for:',
        `1. Evaluation design · CV claim · nothing to inspect · counts zero · CV · cv-1.pdf · 2026-11-10 · ${PROFILE}#evidence-i1`,
        'The message the candidate will read:',
        'Hi Sara,',
        '',
        'To complete your assessment for Senior AI Engineer, could you share anything that shows the following?',
        '(1) the evaluation harness you described',
        'For example a design note or a repository.',
        '',
        'A link or file is fine. Please do not send code or documents your employer owns or that are confidential.',
        'Follow up automatically after 2 days, at most twice',
        'Sent to the candidate’s email on file.',
        inCredalent(confirmationOf(result)),
      ].join('\n'),
    );
    // SAFETY: mutation check: `...shown.claims` put back into the items -> this test failed
    expect(JSON.stringify(result)).not.toContain('evaluation harness for the retrieval');
    expect((result.structuredContent as { items: unknown[] }).items).toEqual([
      {
        competencies: ['Evaluation design'],
        text: 'CV claim · nothing to inspect · counts zero',
        citation: { kind: 'CV', label: 'cv-1.pdf', date: '2026-11-10', link: `${PROFILE}#evidence-i1` },
      },
    ]);
    expect(confirmationOf(result)).toBeDefined();
    expect(evidence.sendRequests).not.toHaveBeenCalled();
    expect(fake.queueEmail).not.toHaveBeenCalled();
    // SAFETY: mutation check: the shown `candidate` given as her email address -> this test failed
    expect(JSON.stringify(result)).not.toMatch(/@example\.com|synthetic-portal-token|\/r\//);
  });

  // SAFETY: mutation check: mcpWriteTool applied for the model whoever confirms -> this test failed (sent)
  it('Scenario Outline: The assistant alone cannot confirm: Request evidence from a candidate', async () => {
    const confirmationId = confirmationOf(await call(input));
    const refused = await call({ ...input, confirmationId });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toBe(onlyYou(confirmationId));
    expect(evidence.sendRequests).not.toHaveBeenCalled();
    expect(fake.queueEmail).not.toHaveBeenCalled();
    // Still unused, so the member can still confirm it.
    expect(workspaces.useConfirmation).not.toHaveBeenCalled();
    expect(await click(confirmationId)).toContain('Sent to Sara Al Qahtani.');
  });

  it('Scenario: The member’s click sends and audits via the connector', async () => {
    const preview = await call(input);
    const done = await click(confirmationOf(preview));
    expect(done).toContain('Sent to Sara Al Qahtani.');
    expect(evidence.sendRequests).toHaveBeenCalledOnce();
    expect(evidence.sendRequests).toHaveBeenCalledWith(expect.anything(), [
      expect.objectContaining({
        requestId: REQUEST,
        message: draft.value.message,
        followUp: true,
        channel: 'email',
        reason: 'Confirmed in Credalent, prepared in Claude',
        connector: { client: 'Claude', tool: 'request_evidence' },
      }),
    ]);
    // SAFETY: mutation check: the sent result text carried the portal token -> this test failed
    expect(JSON.stringify(done)).not.toMatch(/synthetic-portal-token|@example\.com/);
  });

  it('Scenario: Confirming twice sends once', async () => {
    const confirmationId = confirmationOf(await call(input));
    await click(confirmationId);
    expect(await click(confirmationId)).toBe('stale');
    expect(text(await call({ ...input, confirmationId }))).toBe(UNCONFIRMED);
    expect(evidence.sendRequests).toHaveBeenCalledOnce();
  });

  it('a message edited in Credalent after the preview makes the confirm stale, and nothing is sent', async () => {
    const preview = await call(input);
    draft.value = { ...draft.value, message: 'Edited in Credalent' };
    expect(await click(confirmationOf(preview))).toBe('stale');
    expect(text(await call({ ...input, confirmationId: confirmationOf(preview) }))).toBe(UNCONFIRMED);
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped `openClaims` from request_evidence's `confirms` -> this test failed (sent)
  it('Scenario Outline: A click after Sara’s open claims changed sends nothing', async () => {
    const preview = await call(input);
    evidence.listEvidenceForCandidate.mockResolvedValue([]);
    expect(await click(confirmationOf(preview))).toBe('stale');
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });

  it('Scenario Outline: A click once ChatGPT and Claude are off sends nothing', async () => {
    const preview = await call(input);
    workspaces.getSettings.mockResolvedValueOnce({
      connectorEnabled: false,
      evidenceFollowUpAfterDays: 2,
      evidenceFollowUpMax: 2,
    });
    expect(await click(confirmationOf(preview))).toBe('stale');
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });

  // AIV-P2-163: an open draft made in Credalent may ask nothing, or ask about the work of someone held.
  it.each([
    ['nothing_to_request', 'mcp.evidenceRequest.nothing'],
    ['not_assessed', 'mcp.evidenceRequest.notAssessed'],
  ] as const)('a send refused as %s says why', async (code, said) => {
    const preview = await call(input);
    evidence.sendRequests.mockRejectedValueOnce(new EvidenceError(code));
    expect(await click(confirmationOf(preview))).toBe(said);
  });

  // SAFETY: mutation check: the emailOff refusal removed from `prepared` -> the "outbound email is off" row failed
  it.each([
    ['the workspace’s outbound email is off', () => (fake.outbound = false)],
    ['Sara has no email on file', () => fake.person.mockResolvedValue({ id: SARA, emails: [] })],
  ])('Scenario Outline: When Credalent cannot email: %s', async (_condition, given) => {
    const preview = await call(input);
    given();
    expect(await click(confirmationOf(preview))).toBe('mcp.evidenceRequest.emailOff');
    expect(evidence.sendRequests).not.toHaveBeenCalled();
    const result = await call(input);
    expect(text(result)).toBe(`${EMAIL_OFF} ${PROFILE}`);
    expect(JSON.stringify(result)).not.toContain('synthetic-portal-token');
  });

  it.each(['hiring_owner', 'interviewer'])('Scenario Outline: Who may request evidence: %s', async (role) => {
    const preview = await call(input);
    ctx.role = role;
    expect(text(await call({ ...input, confirmationId: confirmationOf(preview) }))).toBe(REFUSED);
    // SAFETY: mutation check: dropped authorize from mcpWriteTool's byPerson -> both rows failed (sent)
    await expect(click(confirmationOf(preview))).rejects.toBeInstanceOf(ForbiddenError);
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });

  it('saves the drafted message on the draft as the preview showed it, via the connector', async () => {
    await call(input);
    expect(evidence.saveRequestMessage).toHaveBeenCalledWith(expect.anything(), REQUEST, draft.value.message, {
      client: 'Claude',
      tool: 'request_evidence',
    });
  });

  const UNEDITED = `This message still quotes the candidate’s claims word for word, so Credalent will not send it as it stands. Write it in Credalent: ${PROFILE}`;

  it('never sends the template unedited: with no drafted message it points to Credalent', async () => {
    evidence.draftRequestMessage.mockResolvedValue({ request: draft.value, drafted: null });
    const result = await call(input);
    expect(text(result)).toBe(UNEDITED);
    expect(confirmationOf(result)).toBeUndefined();
    expect(evidence.saveRequestMessage).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: the sendsTemplateUnedited check removed from `prepared` -> this test failed
  it('never sends a saved message that is still the template with a new greeting', async () => {
    const claim = 'Designed the evaluation harness for the retrieval system';
    draft.value = {
      ...draft.value,
      message: `Dear Sara,\n\nTo complete your assessment for Senior AI Engineer, could you share anything that shows the work behind this point?\n(1) “${claim}”`,
    };
    const preview = await call(input);
    expect(text(preview)).toBe(UNEDITED);
    expect(confirmationOf(preview)).toBeUndefined();
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: the repeatsClaim check removed from `prepared` -> the three rows below failed;
  // moved after saveRequestMessage -> the "saved message is unchanged" assertion failed
  it.each([
    ['preview', 'built a Gulf Arabic evaluation set'],
    ['preview, case and punctuation', 'BUILT a Gulf-Arabic evaluation set!'],
    ['click', 'built a Gulf Arabic evaluation set'],
  ])('Scenario Outline: a message repeating the candidate’s words is refused: %s', async (kind, words) => {
    const claim = 'States they built a Gulf Arabic evaluation set. Nothing to inspect yet.';
    draft.value = { ...draft.value, message: 'Hi Sara, thanks', items: [{ itemId: 'i1', claim, competencyId: 'c1' }] };
    const saved = `Hi Sara, please share how you ${words} and what it showed.`;
    draft.value = { ...draft.value, message: saved };
    if (kind === 'click') {
      // A confirmation from an earlier preview, bound to the message now saved (the click re-reads and re-checks it).
      const bound = { ...input, message: saved, openClaims: ['c1 i1'] };
      const id = await workspaces.prepareConfirmation(ctx, 'request_evidence', bound, {
        client: 'Claude',
        fields: input,
      });
      expect(await click(id)).toBe('mcp.evidenceRequest.quotes');
    }
    const result = await call(input);
    expect(text(result)).toBe(QUOTES);
    expect(confirmationOf(result)).toBeUndefined();
    expect(evidence.sendRequests).not.toHaveBeenCalled();
    expect(evidence.saveRequestMessage).not.toHaveBeenCalled();
    expect(fake.queueEmail).not.toHaveBeenCalled();
    expect(draft.value.message).toBe(saved);
    expect(JSON.stringify(result)).not.toMatch(/Gulf|Arabic/);
  });

  it('sends a request with no claim to quote (the listed GitHub profile only) on the template, as the app does', async () => {
    draft.value = { ...draft.value, items: [], listedProfile: { url: 'https://code.credalent.example/sara' } };
    evidence.draftRequestMessage.mockResolvedValue({ request: draft.value, drafted: null });
    const result = await call(input);
    expect(text(result)).toContain('Your CV lists a GitHub profile we could not open.');
    expect(confirmationOf(result)).toBeDefined();
  });

  it('says so when nothing rests on a claim, and when a request was sent already', async () => {
    draft.value = {};
    evidence.createDraftRequest.mockRejectedValue(new EvidenceError('nothing_to_request'));
    expect(text(await call(input))).toBe(
      'Nothing rests on a claim for Sara Al Qahtani on this job, so there is nothing to request.',
    );
    evidence.getOpenRequest.mockResolvedValue({ id: REQUEST, status: 'sent' });
    expect(text(await call(input))).toBe(
      `Sara Al Qahtani already has a request sent for this job. Open it in Credalent: ${PROFILE}`,
    );
  });
});
