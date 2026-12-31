import { CandidateError } from '@credalent/candidates';
import { EvidenceError } from '@credalent/evidence';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openEvidenceRequest,
  prepareEvidenceRequestLink,
  reissueEvidenceRequestLink,
  resendEvidenceRequest,
  saveEvidenceRequestFacts,
  saveEvidenceRequestItemWording,
  redraftEvidenceRequest,
  saveEvidenceRequestMessage,
  saveEvidenceRequestQuestions,
  sendEvidenceRequests,
} from './evidenceRequest.ts';

// AIV-P1-038: "Request evidence" opens a draft and its message; nothing is sent. AIV-P1-039: only "Send request"
// sends. Drafting, sending once, the audit and row-level security are proven against PostgreSQL in
// tests/integration/src/evidence-requests.test.ts.
const CANDIDATE = '0190d4a2-0000-7000-8000-0000000000a1';
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const REQUEST = '0190d4a2-0000-7000-8000-0000000000d1';
const ctx = {};
const items = [{ competencyId: 'c1', itemId: 'i1', claim: 'Cut the cost per request by 40%.' }];
const draft = { id: REQUEST, status: 'draft', message: null, items, listedProfile: null };
const evidence = vi.hoisted(() => ({
  getOpenRequest: vi.fn(),
  createDraftRequest: vi.fn(),
  draftRequestMessage: vi.fn(),
  listRequestQuestions: vi.fn(async () => []),
  saveRequestMessage: vi.fn(),
  saveRequestQuestions: vi.fn(),
  saveRequestItemWording: vi.fn(),
  saveRequestFacts: vi.fn(),
  sendRequests: vi.fn(),
  reissuePortalLink: vi.fn(),
  prepareLink: vi.fn(),
  resendRequest: vi.fn(),
  getRequest: vi.fn(),
}));
const authorize = vi.hoisted(() => vi.fn());
const queueEmail = vi.hoisted(() => vi.fn());
const outbound = vi.hoisted(() => ({ on: true }));
const thrown = vi.hoisted(() => ({ value: undefined as unknown }));
// The one person with no email on any record, by person id (AIV-P1-213); null: everyone has one.
const unreachable = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => evidence }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn(ctx) }),
  workspaceSteps: () => (fn: (c: object) => unknown) => fn(ctx),
  // As the real one: the input parsed first, then the role checked, then the handler, in one transaction.
  workspaceAction:
    (
      action: string,
      handler: (c: object, input: unknown) => unknown,
      {
        input,
        resource,
      }: { input: { parse(v: unknown): unknown }; resource?: (c: object, input: unknown) => Promise<unknown> },
    ) =>
    async (raw: unknown) => {
      const parsed = input.parse(raw);
      // The job the action names, for a recruiter in a group; nobody else names one.
      const job = await resource?.(ctx, parsed);
      await (job ? authorize(ctx, action, job) : authorize(ctx, action));
      // What the handler throws is what the real transaction rolls back on: kept for the name check (AIV-P1-213).
      return Promise.resolve(handler(ctx, parsed)).catch((error: unknown) => {
        thrown.value = error;
        throw error;
      });
    },
}));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({
    getJob: async () => ({ id: '0190d4a2-0000-7000-9000-000000001031', clientId: null, title: 'Senior AI Engineer' }),
  }),
  // The approved rubric names a competency ask (AIV-P1-455).
  getApprovedRubricReads: () => ({
    approvedRubric: async () => ({ id: 'v1', competencies: [{ id: 'c2', name: 'Retrieval and evaluation' }] }),
  }),
}));
// AIV-P1-497: a corrected address is saved on the person (the real module checks and audits it); here it becomes the
// address `contactEmails` then finds.
const correctEmail = vi.hoisted(() => vi.fn());
const person = vi.hoisted(() => ({ value: { emails: ['sara.al.qahtani@example.com'] } as { emails: string[] } }));
// AIV-P1-296: her own record holds no email; `person.value.emails` is what `contactEmails` finds on a record merged into
// hers, so every send here reaches that address only through it.
// SAFETY: mutation check: read `person.emails[0]` again in the send, the resend and the preview -> the send, resend and
// open tests below failed (no email: copied link, `noEmail`).
vi.mock('@/server/people', () => ({
  getCandidates: () => ({
    // Every person is "Arjun Menon": the name check below looks for it anywhere it must not be (AIV-P1-213).
    getPerson: async (_c: object, id: string) => ({ id, displayName: 'Arjun Menon', emails: [] }),
    contactEmails: async (_c: object, id: string) => (id === unreachable.id ? [] : person.value.emails),
    correctEmail: correctEmail,
  }),
}));
vi.mock('@/server/notifications', () => ({
  getNotifications: () =>
    outbound.on
      ? {
          notifications: {
            queueEmail,
            deleteUrl: (w: string, c: string) => `https://credalent.example/l/delete/${w}.${c}`,
          },
          origin: 'https://credalent.example',
        }
      : null,
  senderFor: async () => ({ name: 'Alex Recruiter', shortName: 'Alex', email: 'alex@example.com', workspace: 'Demo' }),
}));
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
  outbound.on = true;
  person.value = { emails: ['sara.al.qahtani@example.com'] };
  unreachable.id = null;
  thrown.value = undefined;
  evidence.getRequest.mockResolvedValue(draft);
  evidence.getRequest.mockImplementation(async (_c, id: string) => ({ ...draft, id }));
  // The module's send: it calls back to queue each email (or seal a link's reminders) with the request's token: the one
  // the person sent for a link (AIV-P2-163), else the one it issued.
  evidence.sendRequests.mockImplementation(
    async (
      _c,
      sends: {
        requestId: string;
        portalToken?: string;
        queueEmail?: (s: object) => Promise<unknown>;
        sealReminders?: (s: object) => Promise<unknown>;
      }[],
    ) => {
      const sent = sends.map(({ requestId: id, portalToken }) => ({
        request: { ...draft, id },
        portalToken: portalToken ?? `tok_${id}`,
      }));
      for (const [i, send] of sends.entries()) await (send.queueEmail ?? send.sealReminders)?.(sent[i] ?? {});
      return sent;
    },
  );
  evidence.draftRequestMessage.mockResolvedValue({ request: draft, drafted: null });
});

describe('openEvidenceRequest', () => {
  // SAFETY: mutation check: called evidence.sendRequests after drafting in openEvidenceRequest -> this test failed
  it('creates a draft when none is open, and drafts its message without sending it', async () => {
    evidence.getOpenRequest.mockResolvedValue(null);
    evidence.createDraftRequest.mockResolvedValue(draft);
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).toEqual({
      status: 'ready',
      draft: {
        links: [],
        requestId: REQUEST,
        saved: null,
        claims: ['Cut the cost per request by 40%.'],
        asks: [],
        drafted: null,
        listedProfile: false,
        confirmLogin: false,
        noEmail: false,
        // AIV-P2-163: the claim as the upload page words it, the draft's own questions and the rubric's competencies.
        items: [{ key: 'c1', kind: 'claim', name: null, text: 'Cut the cost per request by 40%.', worded: false }],
        questions: [],
        competencies: [{ id: 'c2', name: 'Retrieval and evaluation' }],
        facts: [],
      },
    });
    expect(evidence.createDraftRequest).toHaveBeenCalledWith(ctx, { candidateId: CANDIDATE, jobId: JOB });
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });

  it('AIV-P1-466: a competency ask is listed by its rubric name and line, never quoted as a claim', async () => {
    const ask = { competencyId: 'c2', itemId: null, claim: 'Eval sets and retrieval metrics' };
    const asking = { ...draft, items: [...items, ask] };
    evidence.getOpenRequest.mockResolvedValue(null);
    evidence.createDraftRequest.mockResolvedValue(asking);
    evidence.draftRequestMessage.mockResolvedValue({ request: asking, drafted: null });
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).toMatchObject({
      status: 'ready',
      draft: {
        claims: ['Cut the cost per request by 40%.'],
        asks: [{ name: 'Retrieval and evaluation', expected: 'Eval sets and retrieval metrics' }],
      },
    });
  });

  it('AIV-P1-455: one competency goes to the evidence module, which joins the open draft or starts one', async () => {
    evidence.createDraftRequest.mockResolvedValue(draft);
    const competencyId = '01900000-0000-7000-8000-00000000c0c2';
    await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB, competencyId });
    expect(evidence.createDraftRequest).toHaveBeenCalledWith(ctx, { candidateId: CANDIDATE, jobId: JOB, competencyId });
    // A request sent already comes back as it is, with its chip, and nothing joins it (AIV-P2-163).
    evidence.createDraftRequest.mockClear();
    evidence.getOpenRequest.mockResolvedValue({ ...draft, status: 'sent', sentChannel: 'link', state: 'sentByLink' });
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB, competencyId })).toEqual({
      status: 'linkSent',
      requestId: REQUEST,
      state: 'sentByLink',
    });
    expect(evidence.createDraftRequest).not.toHaveBeenCalled();
  });

  it('AIV-P1-466: a candidate not on the job for this member is the 403 page, never a draft', async () => {
    evidence.getOpenRequest.mockResolvedValue(null);
    evidence.createDraftRequest.mockRejectedValue(new EvidenceError('not_found'));
    await expect(openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).rejects.toThrow('403');
  });

  it('AIV-P1-455: a competency id that is not a uuid is not found, and a competency off the rubric reads "failed"', async () => {
    await expect(openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB, competencyId: 'c2' })).rejects.toThrow();
    evidence.createDraftRequest.mockRejectedValue(new EvidenceError('not_on_rubric'));
    expect(
      await openEvidenceRequest({
        candidateId: CANDIDATE,
        jobId: JOB,
        competencyId: '01900000-0000-7000-8000-00000000c0c3',
      }),
    ).toEqual({ status: 'failed' });
  });

  it('AIV-P1-286: a candidate with no email on file opens a preview that offers the copied link', async () => {
    person.value = { emails: [] };
    evidence.getOpenRequest.mockResolvedValue(null);
    evidence.createDraftRequest.mockResolvedValue(draft);
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).toMatchObject({
      status: 'ready',
      draft: { noEmail: true },
    });
  });

  it('Scenario: The listed profile alone can be requested (AIV-P1-210): a draft with only that item, nothing sent', async () => {
    const listed = {
      ...draft,
      items: [],
      listedProfile: { expansionId: 'x1', login: 'maria-santos-credalent-example' },
    };
    evidence.getOpenRequest.mockResolvedValue(listed);
    evidence.draftRequestMessage.mockResolvedValue({ request: listed, drafted: null });
    const opened = await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB });
    expect(opened).toMatchObject({ status: 'ready', draft: { claims: [], listedProfile: true } });
    // The login stays on the profile and the upload page: the preview learns only that the item is there.
    expect(JSON.stringify(opened)).not.toContain('maria-santos');
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });

  it('reuses the open draft, and says so when the open request was sent already', async () => {
    evidence.getOpenRequest.mockResolvedValue(draft);
    expect((await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).status).toBe('ready');
    expect(evidence.createDraftRequest).not.toHaveBeenCalled();
    evidence.getOpenRequest.mockResolvedValue({ ...draft, status: 'sent', sentChannel: 'email', state: 'sentByEmail' });
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).toEqual({ status: 'alreadySent' });
    // AIV-P1-204: a copied link still waiting can be replaced; once answered it is sent like any other.
    evidence.getOpenRequest.mockResolvedValue({ ...draft, status: 'opened', sentChannel: 'link', state: 'opened' });
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).toEqual({
      status: 'linkSent',
      requestId: REQUEST,
      state: 'opened',
    });
    // AIV-P2-163: an emailed request whose link expired can be replaced too.
    evidence.getOpenRequest.mockResolvedValue({ ...draft, status: 'sent', sentChannel: 'email', state: 'expired' });
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).toEqual({
      status: 'linkSent',
      requestId: REQUEST,
      state: 'expired',
    });
    evidence.getOpenRequest.mockResolvedValue({ ...draft, status: 'answered', sentChannel: 'link', state: 'answered' });
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).toEqual({ status: 'alreadySent' });
  });

  it('nothing resting on a claim is "nothing"; a refusal is the 403 page; a malformed id is not found', async () => {
    evidence.getOpenRequest.mockResolvedValue(null);
    evidence.createDraftRequest.mockRejectedValue(new EvidenceError('nothing_to_request'));
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).toEqual({ status: 'nothing' });
    evidence.getOpenRequest.mockRejectedValue(new ForbiddenError());
    await expect(openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB })).rejects.toThrow('403');
    await expect(openEvidenceRequest({ candidateId: 'x', jobId: JOB })).rejects.toThrow('404');
  });
});

// AIV-P1-783 (F90).
describe('redraftEvidenceRequest: "Try again"', () => {
  it('asks the model again over the same draft; a failure or a malformed id drafts nothing; a refusal is the 403 page', async () => {
    const drafted = { phrases: ['the cost-per-request reduction'], examples: ['a document'] };
    evidence.draftRequestMessage.mockClear();
    evidence.draftRequestMessage.mockResolvedValueOnce({ request: draft, drafted });
    expect(await redraftEvidenceRequest({ requestId: REQUEST })).toEqual({ drafted });
    expect(evidence.draftRequestMessage).toHaveBeenCalledExactlyOnceWith(expect.anything(), REQUEST, true);
    expect(await redraftEvidenceRequest({ requestId: 'x' })).toEqual({ drafted: null });
    expect(evidence.draftRequestMessage).toHaveBeenCalledOnce();
    evidence.draftRequestMessage.mockRejectedValueOnce(new EvidenceError('request_status'));
    expect(await redraftEvidenceRequest({ requestId: REQUEST })).toEqual({ drafted: null });
    // SAFETY: mutation check: dropped the ForbiddenError branch of redraftEvidenceRequest -> this assertion failed
    evidence.draftRequestMessage.mockRejectedValueOnce(new ForbiddenError());
    await expect(redraftEvidenceRequest({ requestId: REQUEST })).rejects.toThrow('403');
  });
});

describe('saveEvidenceRequestMessage', () => {
  it('saves a non-empty message on the draft; an empty one is refused before the module', async () => {
    expect(await saveEvidenceRequestMessage({ requestId: REQUEST, message: 'Hi Sara,' })).toEqual({ ok: true });
    expect(evidence.saveRequestMessage).toHaveBeenCalledWith(ctx, REQUEST, 'Hi Sara,');
    expect(await saveEvidenceRequestMessage({ requestId: REQUEST, message: '  ' })).toEqual({ ok: false });
    evidence.saveRequestMessage.mockRejectedValueOnce(new EvidenceError('request_status'));
    expect(await saveEvidenceRequestMessage({ requestId: REQUEST, message: 'Later.' })).toEqual({ ok: false });
  });
});

// AIV-P2-163: the recruiter's own questions and an item's wording on a draft. The module's checks, the audit and
// row-level security are proven against PostgreSQL in tests/integration/src/request-questions.test.ts.
const QUESTION = {
  id: '0190d4a2-0000-7000-8000-0000000a0001',
  type: 'single_choice',
  label: 'When could you start?',
  help: '',
  required: true,
  options: ['January', 'February'],
  competencyId: '',
  task: '',
  minutes: '',
  aiPolicy: '',
};

describe('saveEvidenceRequestQuestions (AIV-P2-163)', () => {
  it('saves the checked list on the draft and returns it as stored', async () => {
    const outcome = await saveEvidenceRequestQuestions({ requestId: REQUEST, questions: [QUESTION] });
    expect(outcome).toEqual({
      ok: true,
      questions: [expect.objectContaining({ label: 'When could you start?', help: null })],
    });
    expect(evidence.saveRequestQuestions).toHaveBeenCalledWith(ctx, REQUEST, [
      expect.objectContaining({ minutes: null }),
    ]);
  });

  it.each([
    ['a single choice with one option', [{ ...QUESTION, options: ['January'] }], 'options_min'],
    [
      'a 16th question',
      Array.from({ length: 16 }, (_, i) => ({ ...QUESTION, id: crypto.randomUUID(), label: `Q${i}` })),
      'questions_max',
    ],
    [
      'a work sample of 60 minutes',
      [
        {
          ...QUESTION,
          type: 'work_sample',
          competencyId: '0190d4a2-0000-7000-8000-0000000c0e01',
          task: 'T',
          minutes: '60',
          aiPolicy: 'not_allowed',
        },
      ],
      'minutes',
    ],
  ])('refuses %s by its rule before the module, storing nothing', async (_, questions, error) => {
    expect(await saveEvidenceRequestQuestions({ requestId: REQUEST, questions })).toEqual({ ok: false, error });
    expect(evidence.saveRequestQuestions).not.toHaveBeenCalled();
  });

  it("names the module's refusals: a competency off the guide, a request sent already", async () => {
    evidence.saveRequestQuestions.mockRejectedValueOnce(new EvidenceError('not_on_rubric'));
    expect(await saveEvidenceRequestQuestions({ requestId: REQUEST, questions: [QUESTION] })).toEqual({
      ok: false,
      error: 'not_on_rubric',
    });
    evidence.saveRequestQuestions.mockRejectedValueOnce(new EvidenceError('request_status'));
    expect(await saveEvidenceRequestQuestions({ requestId: REQUEST, questions: [QUESTION] })).toEqual({
      ok: false,
      error: 'alreadySent',
    });
  });

  it('a hiring owner or interviewer gets the 403 page', async () => {
    evidence.saveRequestQuestions.mockRejectedValueOnce(new ForbiddenError());
    await expect(saveEvidenceRequestQuestions({ requestId: REQUEST, questions: [QUESTION] })).rejects.toThrow('403');
  });

  // Scenario "Values never leave the database": a database error quoting the question is logged by its type only.
  it('a failure that quotes the question logs its type only and returns no text', async () => {
    const logged = (['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const).map((level) => vi.spyOn(log, level));
    evidence.saveRequestQuestions.mockRejectedValueOnce(new Error('check violated: When could you start? January'));
    const outcome = await saveEvidenceRequestQuestions({ requestId: REQUEST, questions: [QUESTION] });
    expect(outcome).toEqual({ ok: false, error: 'failed' });
    expect(JSON.stringify([outcome, ...logged.flatMap((spy) => spy.mock.calls)])).not.toMatch(/When could|January/);
    expect(logged.flatMap((spy) => spy.mock.calls)).toContainEqual([
      { area: 'evidence-requests', 'error.type': 'Error' },
      'evidence request questions not saved',
    ]);
  });
});

describe('saveEvidenceRequestItemWording (AIV-P2-163)', () => {
  it('saves the trimmed wording, refuses an empty one, and names a request sent already', async () => {
    expect(
      await saveEvidenceRequestItemWording({ requestId: REQUEST, competencyId: QUESTION.id, wording: ' A link. ' }),
    ).toEqual({ ok: true, wording: 'A link.' });
    expect(evidence.saveRequestItemWording).toHaveBeenCalledWith(ctx, REQUEST, QUESTION.id, ' A link. ');
    evidence.saveRequestItemWording.mockRejectedValueOnce(new EvidenceError('item_wording'));
    expect(
      await saveEvidenceRequestItemWording({ requestId: REQUEST, competencyId: QUESTION.id, wording: ' ' }),
    ).toEqual({
      ok: false,
      error: 'wording',
    });
    evidence.saveRequestItemWording.mockRejectedValueOnce(new EvidenceError('request_status'));
    expect(
      await saveEvidenceRequestItemWording({ requestId: REQUEST, competencyId: QUESTION.id, wording: 'x' }),
    ).toEqual({
      ok: false,
      error: 'alreadySent',
    });
    evidence.saveRequestItemWording.mockRejectedValueOnce(new ForbiddenError());
    await expect(
      saveEvidenceRequestItemWording({ requestId: REQUEST, competencyId: QUESTION.id, wording: 'x' }),
    ).rejects.toThrow('403');
  });
});

describe('the "Practical facts" block and questions-only drafts (AIV-P2-163)', () => {
  it('saves the parts chosen through the evidence module, in the block order', async () => {
    expect(await saveEvidenceRequestFacts({ requestId: REQUEST, facts: ['shifts', 'notice'] })).toEqual({
      ok: true,
      facts: ['notice', 'shifts'],
    });
    expect(evidence.saveRequestFacts).toHaveBeenCalledWith(ctx, REQUEST, ['shifts', 'notice']);
  });

  it('refuses a part off the list before the module, and answers a sent request and a 403 as the other edits do', async () => {
    expect(await saveEvidenceRequestFacts({ requestId: REQUEST, facts: ['nationality'] })).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(evidence.saveRequestFacts).not.toHaveBeenCalled();
    evidence.saveRequestFacts.mockRejectedValueOnce(new EvidenceError('request_status'));
    expect(await saveEvidenceRequestFacts({ requestId: REQUEST, facts: ['notice'] })).toEqual({
      ok: false,
      error: 'alreadySent',
    });
    evidence.saveRequestFacts.mockRejectedValueOnce(new ForbiddenError());
    await expect(saveEvidenceRequestFacts({ requestId: REQUEST, facts: ['notice'] })).rejects.toThrow('403');
  });

  it('"Ask your own questions" opens a draft of only questions and facts, also for someone held', async () => {
    const empty = { ...draft, items: [], factsAsked: ['notice'] };
    evidence.getOpenRequest.mockResolvedValue(null);
    evidence.createDraftRequest.mockResolvedValue(empty);
    evidence.draftRequestMessage.mockResolvedValue({ request: empty, drafted: null });
    expect(await openEvidenceRequest({ candidateId: CANDIDATE, jobId: JOB, questionsOnly: true })).toMatchObject({
      status: 'ready',
      draft: { claims: [], asks: [], items: [], facts: ['notice'] },
    });
    expect(evidence.createDraftRequest).toHaveBeenCalledWith(ctx, {
      candidateId: CANDIDATE,
      jobId: JOB,
      questionsOnly: true,
    });
  });

  it('a draft that asks nothing is refused at the send as "nothing", and nothing is sent', async () => {
    evidence.getRequest.mockResolvedValue({ ...draft, candidateId: CANDIDATE, jobId: JOB });
    evidence.sendRequests.mockRejectedValueOnce(new EvidenceError('nothing_to_request'));
    expect(
      await sendEvidenceRequests({
        requests: [{ requestId: REQUEST, message: 'Hi Sara, a few questions.' }],
        followUp: false,
        reason: 'Synthetic: questions only',
      }),
    ).toEqual({ status: 'nothing' });
  });
});

describe('sendEvidenceRequests', () => {
  const OTHER = '0190d4a2-0000-7000-8000-0000000000d2';
  const message = 'Hi Sara, could you share the cost dashboard?';
  const input = (over: object = {}) => ({
    requests: [{ requestId: REQUEST, message }],
    followUp: true,
    reason: 'Missing backlog evidence',
    ...over,
  });

  it('Scenario: Send one request: sent with the message as shown, the email queued with its portal link only', async () => {
    expect(await sendEvidenceRequests(input({ followUp: false }))).toEqual({ status: 'sent', count: 1 });
    expect(authorize).toHaveBeenCalledWith(ctx, 'candidate.create');
    expect(evidence.sendRequests).toHaveBeenCalledWith(ctx, [
      {
        requestId: REQUEST,
        message,
        followUp: false,
        reason: 'Missing backlog evidence',
        withoutListedProfile: false,
        channel: 'email',
        queueEmail: expect.any(Function),
      },
    ]);
    expect(queueEmail).toHaveBeenCalledOnce();
    const [, email] = queueEmail.mock.calls[0] ?? [];
    expect(email).toMatchObject({
      template: 'evidence-request',
      to: 'sara.al.qahtani@example.com',
      causedBy: REQUEST,
      data: {
        jobTitle: 'Senior AI Engineer',
        message,
        link: `https://credalent.example/r/tok_${REQUEST}`,
        deleteUrl: expect.stringMatching(/^https:\/\/credalent\.example\/l\/delete\//),
      },
    });
    // AIV-P1-689: the page behind the preview is read again, so it shows the request waiting.
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout');
  });

  it('Scenario: Send in bulk: each request sent in one module call, with its own message, email and link', async () => {
    const requests = [REQUEST, OTHER].map((requestId) => ({ requestId, message: `${message} ${requestId}` }));
    expect(await sendEvidenceRequests(input({ requests }))).toEqual({ status: 'sent', count: 2 });
    // One call, so the module writes every audit entry after every request's writes (AGENTS.md 3.6).
    expect(evidence.sendRequests).toHaveBeenCalledOnce();
    expect(queueEmail.mock.calls.map(([, e]) => [e.causedBy, e.data.message, e.data.link])).toEqual(
      requests.map((r) => [r.requestId, r.message, `https://credalent.example/r/tok_${r.requestId}`]),
    );
  });

  // SAFETY: mutation check: removed the sendsTemplateUnedited refusal in sendEvidenceRequests -> this test failed
  it('the unedited template is never sent, even with its greeting changed', async () => {
    const template =
      'Hi there,\n\nTo complete your assessment for Senior AI Engineer, could you share anything that shows the work behind this point?\n(1) “Cut the cost per request by 40%.”\n\nThanks.';
    expect(await sendEvidenceRequests(input({ requests: [{ requestId: REQUEST, message: template }] }))).toEqual({
      status: 'unedited',
    });
    expect(evidence.sendRequests).not.toHaveBeenCalled();
    expect(queueEmail).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: built the send's template from every item, asks included (`claimGroups(request.items)`) -> this
  // test failed (the claim's unedited template was sent)
  it("AIV-P1-466: beside a competency ask, the claim's unedited template is still refused; asks alone need no rewrite", async () => {
    const ask = { competencyId: 'c2', itemId: null, claim: 'Eval sets and retrieval metrics' };
    evidence.getRequest.mockResolvedValue({ ...draft, items: [...items, ask] });
    const template =
      'Hi there,\n\nTo complete your assessment for Senior AI Engineer, could you share anything that shows the work behind this point?\n(1) “Cut the cost per request by 40%.”\n\nThanks.';
    expect(await sendEvidenceRequests(input({ requests: [{ requestId: REQUEST, message: template }] }))).toEqual({
      status: 'unedited',
    });
    evidence.getRequest.mockResolvedValue({ ...draft, items: [ask] });
    const asks =
      'Hi there,\n\nTo complete your assessment for Senior AI Engineer, could you share work that shows this competency?\n(1) Retrieval and evaluation: Eval sets and retrieval metrics';
    expect(await sendEvidenceRequests(input({ requests: [{ requestId: REQUEST, message: asks }] }))).toEqual({
      status: 'sent',
      count: 1,
    });
  });

  it('Scenario: The listed profile left out (AIV-P1-210): the module is told to remove it before the send', async () => {
    const requests = [{ requestId: REQUEST, message, withoutListedProfile: true }];
    expect(await sendEvidenceRequests(input({ requests }))).toEqual({ status: 'sent', count: 1 });
    expect(evidence.sendRequests).toHaveBeenCalledWith(ctx, [
      expect.objectContaining({ requestId: REQUEST, withoutListedProfile: true }),
    ]);
  });

  it('a request for the listed profile only quotes no claim, so its message needs no rewrite', async () => {
    evidence.getRequest.mockResolvedValue({ ...draft, items: [] });
    const template =
      'Hi Maria,\n\nYour CV lists a GitHub profile we could not open. To complete your assessment for Senior AI Engineer, could you share a link to a public repository of your own work?';
    expect(await sendEvidenceRequests(input({ requests: [{ requestId: REQUEST, message: template }] }))).toEqual({
      status: 'sent',
      count: 1,
    });
  });

  it('Scenario: Double click sends once: a request sent already is not sent again', async () => {
    evidence.getRequest.mockResolvedValueOnce({ ...draft, status: 'sent' });
    expect(await sendEvidenceRequests(input())).toEqual({ status: 'alreadySent' });
    // Two racing sends: the module's compare-and-set refuses the second.
    evidence.sendRequests.mockRejectedValueOnce(new EvidenceError('request_status'));
    expect(await sendEvidenceRequests(input())).toEqual({ status: 'alreadySent' });
    expect(queueEmail).not.toHaveBeenCalled();
  });

  it('AIV-P1-286: a request to a candidate with no email on file is never emailed: refused, nothing queued', async () => {
    person.value = { emails: [] };
    expect(await sendEvidenceRequests(input())).toEqual({ status: 'noEmail', requestId: REQUEST });
    expect(evidence.sendRequests).not.toHaveBeenCalled();
    expect(queueEmail).not.toHaveBeenCalled();
  });

  // Scenario Outline "The recruiter sends it any way": Copy link (or Share on WhatsApp), then "I sent it".
  const TOKEN = 'a'.repeat(43);
  const linkSend = (over: object = {}) =>
    input({ requests: [{ requestId: REQUEST, message, portalToken: TOKEN }], ...over });

  it('Scenario: "I sent it" sends by the link the person sent, and its reminders are sealed with that link, never sent now', async () => {
    expect(await sendEvidenceRequests(linkSend())).toEqual({ status: 'sent', count: 1 });
    expect(evidence.sendRequests).toHaveBeenCalledWith(ctx, [
      {
        requestId: REQUEST,
        message,
        followUp: true,
        reason: 'Missing backlog evidence',
        withoutListedProfile: false,
        channel: 'link',
        portalToken: TOKEN,
        sealReminders: expect.any(Function),
      },
    ]);
    // Held: sealed for the two reminders, which reach her address on file, and never sent itself.
    expect(queueEmail).toHaveBeenCalledOnce();
    expect(queueEmail.mock.calls[0]?.[1]).toMatchObject({
      template: 'evidence-request',
      to: 'sara.al.qahtani@example.com',
      hold: true,
      data: { link: `https://credalent.example/r/${TOKEN}` },
    });
  });

  it('"I sent it" for a candidate with no email on file, or with sending off, seals no reminder', async () => {
    person.value = { emails: [] };
    expect(await sendEvidenceRequests(linkSend())).toEqual({ status: 'sent', count: 1 });
    outbound.on = false;
    person.value = { emails: ['sara.al.qahtani@example.com'] };
    expect(await sendEvidenceRequests(linkSend())).toEqual({ status: 'sent', count: 1 });
    for (const [, [send]] of evidence.sendRequests.mock.calls)
      expect(send).toEqual(expect.not.objectContaining({ sealReminders: expect.anything() }));
    expect(queueEmail).not.toHaveBeenCalled();
  });

  it('a link token that is not one is refused before the module', async () => {
    const requests = [{ requestId: REQUEST, message, portalToken: '/r/abc?name=Sara' }];
    expect(await sendEvidenceRequests(input({ requests }))).toEqual({ status: 'failed' });
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });

  // Scenario "A request is Sent only when its email was queued": the module rolls the send back with the queue.
  it('a send whose email could not be queued reads "Not sent" (failed), and the same send tried again goes', async () => {
    evidence.sendRequests.mockRejectedValueOnce(new Error('queue unavailable'));
    expect(await sendEvidenceRequests(input())).toEqual({ status: 'failed' });
    expect(await sendEvidenceRequests(input())).toEqual({ status: 'sent', count: 1 });
  });

  // SAFETY: mutation check: put the name into the Refused message (`super(`${status} Arjun`)`) -> "The name stays on
  // screen only" failed; logged `person.displayName` at the refusal -> it failed; refused with `requests[0].requestId`
  // instead of the request with no email -> it failed (names the wrong person).
  it('Scenario: The name stays on screen only: a bulk send with no email returns the outcome and opaque request id alone (AIV-P1-213)', async () => {
    // Each request is for a person of its own id; only the second has no email.
    evidence.getRequest.mockImplementation(async (_c, id: string) => ({ ...draft, id, candidateId: id }));
    unreachable.id = OTHER;
    const logged = (['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const).map((level) => vi.spyOn(log, level));
    const requests = [REQUEST, OTHER].map((requestId) => ({ requestId, message }));
    const outcome = await sendEvidenceRequests(input({ requests }));
    expect(outcome).toEqual({ status: 'noEmail', requestId: OTHER });
    expect((thrown.value as Error).message).toBe('noEmail');
    // All or none: refused before the module writes anything, so every draft stays a draft and nothing is queued.
    expect(evidence.sendRequests).not.toHaveBeenCalled();
    expect(queueEmail).not.toHaveBeenCalled();
    // This action emits no telemetry of its own; traces go through the allowlist scrubber (AGENTS.md 1.2).
    expect(JSON.stringify([outcome, logged.map((spy) => spy.mock.calls)])).not.toMatch(/Arjun|Menon/);
  });

  it('with sending off, a bulk send is refused', async () => {
    const requests = [REQUEST, OTHER].map((requestId) => ({ requestId, message }));
    outbound.on = false;
    expect(await sendEvidenceRequests(input({ requests }))).toEqual({ status: 'failed' });
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });

  describe('with sending off (AIV-P1-204)', () => {
    beforeEach(() => {
      outbound.on = false;
    });

    it('Credalent emails nothing: an email send is refused, and a link the person sent goes, nothing queued', async () => {
      expect(await sendEvidenceRequests(input())).toEqual({ status: 'failed' });
      expect(evidence.sendRequests).not.toHaveBeenCalled();
      expect(await sendEvidenceRequests(linkSend())).toEqual({ status: 'sent', count: 1 });
      expect(evidence.sendRequests).toHaveBeenCalledWith(ctx, [
        expect.objectContaining({ channel: 'link', portalToken: TOKEN }),
      ]);
      expect(queueEmail).not.toHaveBeenCalled();
    });

    // SAFETY: mutation check: moved the sendsTemplateUnedited refusal below the link path's push -> this test failed
    it('the unedited template is refused on the link path too', async () => {
      const template =
        'Hi,\n\nTo complete your assessment for Senior AI Engineer, could you share anything that shows the work behind this point?\n(1) “Cut the cost per request by 40%.”';
      const requests = [{ requestId: REQUEST, message: template, portalToken: TOKEN }];
      expect(await sendEvidenceRequests(input({ requests }))).toEqual({ status: 'unedited' });
      expect(evidence.sendRequests).not.toHaveBeenCalled();
    });

    // SAFETY: mutation check: changed the policy to workspaceAction('candidate.view', …) and let view pass -> this test failed
    it('a hiring owner or an interviewer gets the 403 page and no link exists', async () => {
      authorize.mockRejectedValueOnce(new ForbiddenError());
      await expect(sendEvidenceRequests(input())).rejects.toThrow('403');
      expect(evidence.sendRequests).not.toHaveBeenCalled();
    });
  });

  // SAFETY: mutation check: changed the policy to workspaceAction('candidate.view', …) and let view pass -> this test failed
  it('Scenario: Not allowed: an interviewer gets the 403 page and nothing is queued', async () => {
    authorize.mockImplementation(async (_c, action: string) => {
      if (action === 'candidate.create') throw new ForbiddenError();
    });
    await expect(sendEvidenceRequests(input())).rejects.toThrow('403');
    expect(evidence.sendRequests).not.toHaveBeenCalled();
    expect(queueEmail).not.toHaveBeenCalled();
  });

  it('a malformed input sends nothing', async () => {
    expect(await sendEvidenceRequests(input({ requests: [] }))).toEqual({ status: 'failed' });
    expect(await sendEvidenceRequests(input({ requests: [{ requestId: REQUEST, message: ' ' }] }))).toEqual({
      status: 'failed',
    });
    expect(evidence.sendRequests).not.toHaveBeenCalled();
  });
});

describe('prepareEvidenceRequestLink (AIV-P2-163)', () => {
  beforeEach(() => authorize.mockReset());

  it('"Copy link" makes the draft\'s link and returns it once; nothing is sent or queued', async () => {
    evidence.prepareLink.mockResolvedValue({ request: draft, portalToken: 'tok_draft' });
    expect(await prepareEvidenceRequestLink({ requestId: REQUEST })).toEqual({
      status: 'prepared',
      path: '/r/tok_draft',
      token: 'tok_draft',
    });
    expect(authorize).toHaveBeenCalledWith(ctx, 'candidate.create');
    expect(evidence.sendRequests).not.toHaveBeenCalled();
    expect(queueEmail).not.toHaveBeenCalled();
  });

  it('names a request sent already and a held person; anything else made no link', async () => {
    evidence.prepareLink.mockRejectedValueOnce(new EvidenceError('request_status'));
    expect(await prepareEvidenceRequestLink({ requestId: REQUEST })).toEqual({ status: 'alreadySent' });
    evidence.prepareLink.mockRejectedValueOnce(new EvidenceError('not_assessed'));
    expect(await prepareEvidenceRequestLink({ requestId: REQUEST })).toEqual({ status: 'notAssessed' });
    evidence.prepareLink.mockRejectedValueOnce(new EvidenceError('nothing_to_request'));
    expect(await prepareEvidenceRequestLink({ requestId: REQUEST })).toEqual({ status: 'nothing' });
    evidence.prepareLink.mockRejectedValueOnce(new Error('boom'));
    expect(await prepareEvidenceRequestLink({ requestId: REQUEST })).toEqual({ status: 'failed' });
    expect(await prepareEvidenceRequestLink({ requestId: 'r1' })).toEqual({ status: 'failed' });
  });

  it('a hiring owner or an interviewer gets the 403 page and no link', async () => {
    authorize.mockRejectedValueOnce(new ForbiddenError());
    await expect(prepareEvidenceRequestLink({ requestId: REQUEST })).rejects.toThrow('403');
    expect(evidence.prepareLink).not.toHaveBeenCalled();
  });
});

describe('reissueEvidenceRequestLink (AIV-P1-204)', () => {
  // The send's 403 test leaves its refusal in place.
  beforeEach(() => authorize.mockReset());

  // SAFETY: mutation check: changed the reissue policy to workspaceAction('candidate.view', …) -> this test failed
  it('Scenario: A lost link is replaced: the new link once, its reminders sealed with it, nothing sent', async () => {
    evidence.getRequest.mockResolvedValue({ ...draft, status: 'sent', message: 'Hi Sara,', candidateId: CANDIDATE });
    evidence.reissuePortalLink.mockImplementation(async (_c, _id, seal?: (s: object) => Promise<unknown>) => {
      const reissued = { request: { ...draft, message: 'Hi Sara,' }, portalToken: 'tok_new' };
      await seal?.(reissued);
      return reissued;
    });
    expect(await reissueEvidenceRequestLink({ requestId: REQUEST })).toEqual({ status: 'linked', path: '/r/tok_new' });
    expect(authorize).toHaveBeenCalledWith(ctx, 'candidate.create');
    expect(evidence.reissuePortalLink).toHaveBeenCalledWith(ctx, REQUEST, expect.any(Function));
    expect(queueEmail.mock.calls[0]?.[1]).toMatchObject({
      hold: true,
      data: { message: 'Hi Sara,', link: 'https://credalent.example/r/tok_new' },
    });
    // No address on file: a new link, and nothing sealed.
    person.value = { emails: [] };
    await reissueEvidenceRequestLink({ requestId: REQUEST });
    expect(evidence.reissuePortalLink).toHaveBeenLastCalledWith(ctx, REQUEST, undefined);
  });

  it('a hiring owner or an interviewer gets the 403 page and no new link', async () => {
    authorize.mockRejectedValueOnce(new ForbiddenError());
    await expect(reissueEvidenceRequestLink({ requestId: REQUEST })).rejects.toThrow('403');
    expect(evidence.reissuePortalLink).not.toHaveBeenCalled();
  });

  it("another workspace's request, a racing second press or a malformed id changes nothing", async () => {
    evidence.reissuePortalLink.mockRejectedValueOnce(new EvidenceError('request_not_found'));
    expect(await reissueEvidenceRequestLink({ requestId: REQUEST })).toEqual({ status: 'failed' });
    evidence.reissuePortalLink.mockRejectedValueOnce(new EvidenceError('request_status'));
    expect(await reissueEvidenceRequestLink({ requestId: REQUEST })).toEqual({ status: 'failed' });
    expect(await reissueEvidenceRequestLink({ requestId: 'r1' })).toEqual({ status: 'failed' });
  });
});

describe('resendEvidenceRequest (AIV-P1-170)', () => {
  const sent = {
    ...draft,
    status: 'sent',
    message: 'Hi Sara, could you share the cost dashboard?',
    candidateId: CANDIDATE,
  };
  beforeEach(() => {
    authorize.mockReset();
    evidence.getRequest.mockResolvedValue(sent);
    evidence.resendRequest.mockImplementation(
      async (_c: object, id: string, queue: (s: { request: { id: string }; portalToken: string }) => unknown) =>
        queue({ request: { id }, portalToken: 'tok_new' }),
    );
  });

  // SAFETY: mutation check: changed the resend policy to workspaceAction('candidate.view', …) -> this test failed
  it('Scenario: Sending again queues one email with the message as sent and a new link only', async () => {
    expect(await resendEvidenceRequest({ requestId: REQUEST })).toEqual({ status: 'sent' });
    expect(authorize).toHaveBeenCalledWith(ctx, 'candidate.create');
    expect(evidence.resendRequest).toHaveBeenCalledWith(ctx, REQUEST, expect.any(Function));
    expect(queueEmail).toHaveBeenCalledOnce();
    const [, email] = queueEmail.mock.calls[0] ?? [];
    expect(email).toMatchObject({
      template: 'evidence-request',
      to: 'sara.al.qahtani@example.com',
      causedBy: REQUEST,
      data: { jobTitle: 'Senior AI Engineer', message: sent.message, link: 'https://credalent.example/r/tok_new' },
    });
  });

  it('a corrected address is saved on the person and the email goes to it, once', async () => {
    correctEmail.mockImplementationOnce(async (_c: object, _id: string, email: string) => {
      person.value = { emails: [email] };
    });
    expect(await resendEvidenceRequest({ requestId: REQUEST, email: 'sara.alqahtani@example.com' })).toEqual({
      status: 'sent',
    });
    expect(correctEmail).toHaveBeenCalledWith(ctx, expect.any(String), 'sara.alqahtani@example.com');
    expect(queueEmail).toHaveBeenCalledOnce();
    expect(queueEmail.mock.calls[0]?.[1]).toMatchObject({ to: 'sara.alqahtani@example.com' });
  });

  it('without a corrected address nothing is saved on the person', async () => {
    expect(await resendEvidenceRequest({ requestId: REQUEST })).toEqual({ status: 'sent' });
    expect(correctEmail).not.toHaveBeenCalled();
  });

  it('an invalid or already used address sends nothing and says which', async () => {
    correctEmail.mockRejectedValueOnce(new CandidateError('invalid_identifier'));
    expect(await resendEvidenceRequest({ requestId: REQUEST, email: 'not-an-address' })).toEqual({
      status: 'invalidEmail',
    });
    correctEmail.mockRejectedValueOnce(new CandidateError('email_taken'));
    expect(await resendEvidenceRequest({ requestId: REQUEST, email: 'omar@example.com' })).toEqual({
      status: 'emailTaken',
    });
    expect(queueEmail).not.toHaveBeenCalled();
  });

  it('a hiring owner or an interviewer gets the 403 page and nothing is queued', async () => {
    authorize.mockRejectedValueOnce(new ForbiddenError());
    await expect(resendEvidenceRequest({ requestId: REQUEST })).rejects.toThrow('403');
    expect(evidence.resendRequest).not.toHaveBeenCalled();
    expect(queueEmail).not.toHaveBeenCalled();
  });

  it('a second press, no email on record, sending off or a malformed id sends nothing', async () => {
    evidence.resendRequest.mockRejectedValueOnce(new EvidenceError('request_status'));
    expect(await resendEvidenceRequest({ requestId: REQUEST })).toEqual({ status: 'alreadySent' });
    person.value = { emails: [] };
    expect(await resendEvidenceRequest({ requestId: REQUEST })).toEqual({ status: 'noEmail' });
    outbound.on = false;
    expect(await resendEvidenceRequest({ requestId: REQUEST })).toEqual({ status: 'failed' });
    expect(await resendEvidenceRequest({ requestId: 'r1' })).toEqual({ status: 'failed' });
    expect(queueEmail).not.toHaveBeenCalled();
  });
});

// AIV-P2-219 (ADR-029 point 11): the policy refuses `candidate.create` with no job for a recruiter in a group, so each
// action names the stored request's job. The module's own checks are tests/integration/src/group-evidence.test.ts.
describe('for a recruiter in a group', () => {
  const grouped = ctx as { reach?: object };
  const named = { jobId: JOB, clientId: null };
  const actions = {
    send: () =>
      sendEvidenceRequests({
        requests: [{ requestId: REQUEST, message: 'Hi Sara, could you share the cost dashboard?' }],
        followUp: true,
        reason: 'Missing backlog evidence',
      }),
    prepare: () => prepareEvidenceRequestLink({ requestId: REQUEST }),
    reissue: () => reissueEvidenceRequestLink({ requestId: REQUEST }),
    resend: () => resendEvidenceRequest({ requestId: REQUEST }),
  };
  beforeEach(() => {
    grouped.reach = { jobIds: [JOB], clientIds: [], hiddenJobIds: [], lookJobIds: [] };
    evidence.prepareLink.mockResolvedValue({ portalToken: 'tok_new' });
    evidence.reissuePortalLink.mockResolvedValue({ portalToken: 'tok_new' });
    evidence.getRequest.mockImplementation(async (_c, id: string) => ({ ...draft, id, jobId: JOB, message: 'Sent.' }));
  });
  afterEach(() => {
    delete grouped.reach;
  });

  // SAFETY: mutation check: removed `resource` from the prepare action -> this test failed (the policy was asked with
  // no job, which it refuses for her)
  it.each(Object.keys(actions) as (keyof typeof actions)[])(
    "%s names the stored request's job on her own job",
    async (action) => {
      await actions[action]().catch(() => undefined);
      expect(authorize).toHaveBeenCalledWith(ctx, 'candidate.create', named);
    },
  );

  it.each(Object.keys(actions) as (keyof typeof actions)[])(
    '%s of a request on a job outside her reach is the 403 page, and nothing is sent or made',
    async (action) => {
      // As the evidence module answers her for a request she does not reach.
      evidence.getRequest.mockRejectedValue(new ForbiddenError());
      await expect(actions[action]()).rejects.toThrow('403');
      expect(authorize).not.toHaveBeenCalled();
      for (const write of [
        evidence.sendRequests,
        evidence.prepareLink,
        evidence.reissuePortalLink,
        evidence.resendRequest,
      ])
        expect(write).not.toHaveBeenCalled();
    },
  );
});
