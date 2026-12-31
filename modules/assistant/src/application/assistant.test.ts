import { createAiClient, fakeProvider, fakeService, memoryTokenBudget } from '@credalent/ai';
import type { WorkspaceContext } from '@credalent/workspaces';
import { ForbiddenError } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { AssistantError, PROPOSAL_TTL_MS, type Proposal } from '../domain/proposal.ts';
import { assistantUseCases, type AssistantStore, type Ports } from './assistant.ts';
import { kindOf, type InterviewRead, type Reads } from './tools.ts';

// Feature: Assistant answers with citations (AIV-P2-028) and its actions are previews until confirmed (AIV-P2-030).
// Synthetic cast only (docs/00-product/personas.md).

const W1 = '0190d4a2-0000-7000-8000-000000000001';
const JOB = '0190d4a2-0000-7000-8000-0000000000a1';
const W2_JOB = '0190d4a2-0000-7000-8000-0000000000b2';
const SARA = '0190d4a2-0000-7000-8000-0000000000c1';
const ARJUN = '0190d4a2-0000-7000-8000-0000000000c2';
const PACK = '0190d4a2-0000-7000-8000-0000000000f1';
const R1 = '0190d4a2-0000-7000-8000-0000000000d1';
const NOW = new Date('2026-12-03T09:00:00Z');
const ctx = {
  userId: 'u-recruiter',
  workspaceId: W1,
  role: 'recruiter',
  status: 'active',
  tx: {},
} as unknown as WorkspaceContext;

const persons = [
  { id: SARA, name: 'Sara Al Qahtani', emails: ['sara.al.qahtani@example.com'], phones: ['+44 7700 900123'] },
  { id: ARJUN, name: 'Arjun Menon', emails: ['arjun.menon@example.com'], phones: [] },
];
const row = (
  candidateId: string,
  rank: number,
  backedScore: number,
  upperBound: number,
  leadItemId: string,
  band: { from: number; to: number; width: number } | null = null,
) => ({
  candidateId,
  rank,
  band,
  backedScore,
  upperBound,
  meetsNeed: 4,
  competencyCount: 6,
  confidence: 'High',
  gaps: [],
  leadItemId,
});

function setup(overrides: Partial<Reads> = {}, interviews: InterviewRead[] = []) {
  const reads: Reads = {
    job: async (_c, id) => (id === JOB ? { id: JOB, title: 'Senior AI Engineer', stage: 'round_1' } : null),
    rubric: async () => ({
      id: 'rv-2',
      version: 2,
      competencies: [
        { id: 'k1', name: 'Retrieval and evaluation', weightPercent: 20, levelNeeded: 4, type: 'mandatory' },
      ],
    }),
    ranking: async () => [row(SARA, 1, 72, 85, 'ev-sara'), row(ARJUN, 2, 58, 80, 'ev-arjun')],
    // By default everyone on the job is in the ranking; a test with unassessed applicants overrides it.
    applications: async (c, j) =>
      (await reads.ranking(c, j)).map((r) => ({
        applicationId: `app-${r.candidateId}`,
        personId: r.candidateId,
        name: persons.find((p) => p.id === r.candidateId)?.name ?? null,
      })),
    scorecards: async () => [],
    assessment: async () => [{ competencyId: 'k1', provenLevel: 4, claimedLevel: 5 }],
    evidence: async () => [],
    evidenceItem: async (_c, id) => ({
      id,
      candidateId: id === 'ev-sara' ? SARA : ARJUN,
      excerpt: id === 'ev-sara' ? 'Sara Al Qahtani authored 412 of 460 commits.' : 'Built a retrieval demo.',
      limit: 'Does not show team size.',
      strength: 'strong',
      provenance: 'submitted',
      sourceKind: 'repository',
      sourceLabel: id === 'ev-sara' ? 'llm-eval-harness' : 'rag-demo',
    }),
    people: async () => persons,
    person: async (_c, id) => persons.find((p) => p.id === id) ?? null,
    redactionNames: async () => [...persons.map((p) => p.name), 'Mariam Saleh'],
    cvNames: async () => [],
    interviews: async (_c, of) => interviews.filter((i) => !of || i.candidateId === of.candidateId),
    interview: async () => null,
    pack: async () => null,
    deskJobs: async () => [],
    coverage: async () => new Map(),
    nextSteps: async () => new Map(),
    inbox: async () => [],
    ...overrides,
  };
  const proposals = new Map<string, Proposal>();
  const turns: unknown[] = [];
  const store: AssistantStore = {
    saveTurn: async (t) => void turns.push(t),
    insertProposals: async (rows) => rows.forEach((p) => proposals.set(p.id, { ...p })),
    claim: async (_w, userId, id, at) => {
      const p = proposals.get(id);
      if (!p || p.userId !== userId || p.usedAt) return null;
      p.usedAt = at;
      return { ...p };
    },
  };
  const commands = {
    planNextRound: vi.fn(async () => {}),
    createDraftRequest: vi.fn(async () => true),
    hasOpenRequest: vi.fn(async () => false),
    roundQuestions: vi.fn(async () => 2),
  };
  const auditConfirmed = vi.fn(async () => {});
  let clock = NOW;
  let id = 0;
  const ports = (completion: string | { status: number }): Ports => ({
    storeFor: () => store,
    authorize: async (c) => {
      if (c.role === 'interviewer') throw new ForbiddenError();
    },
    reads,
    commands,
    ai: createAiClient({
      provider: fakeProvider(),
      budget: memoryTokenBudget(),
      service: (served.service = vi.fn(
        fakeService(
          fakeProvider({
            fixtures: [
              typeof completion === 'string' ? { when: 'Question', completion } : { when: 'Question', ...completion },
            ],
          }),
        ),
      )),
      sleep: async () => {},
    }),
    auditConfirmed,
    memberName: async () => 'Alex Recruiter',
    now: () => clock,
    newId: () => `id-${++id}`,
  });
  const served: { service?: ReturnType<typeof vi.fn> } = {};
  return {
    use: (completion: string | { status: number }) => assistantUseCases(ports(completion)),
    served,
    commands,
    proposals,
    turns,
    auditConfirmed,
    later: (ms: number) => (clock = new Date(NOW.getTime() + ms)),
  };
}

const answer = (o: { statements?: unknown[]; refusal?: string | null; action?: unknown }) =>
  JSON.stringify({ statements: o.statements ?? [], refusal: o.refusal ?? null, action: o.action ?? null });
const ranking = { page: 'candidates', jobId: JOB };
const asked = (question: string, context: object = ranking) => ({ context, question });

const proposeMove = async (t: ReturnType<typeof setup>) => {
  const use = t.use(answer({ action: { type: 'move_stage', candidates: ['C1'] } }));
  const result = await use.ask(ctx, asked('Move Sara to Round 2'));
  if (result.status !== 'answered' || !result.previews[0]) throw new Error('no preview');
  return { use, proposalId: result.previews[0].proposalId };
};

describe('Scenario: An answer cites the evidence it uses', () => {
  it('cites Sara\'s "412 of 460 commits" and the rubric weights, each a link in this workspace', async () => {
    const t = setup();
    const result = await t
      .use(
        answer({
          statements: [
            {
              text: 'C1 authored 412 of 460 commits in the eval harness.',
              citations: [{ sourceId: 'S3', quote: 'authored 412 of 460 commits' }],
            },
            {
              text: 'C1 has a higher backed score than C2 on a rubric weighting retrieval at 20%.',
              citations: [
                { sourceId: 'S2', quote: '72 of 100 backed by evidence' },
                { sourceId: 'S1', quote: 'Retrieval and evaluation: weight 20%' },
              ],
            },
          ],
        }),
      )
      .ask(ctx, asked('Why is Sara ranked above Arjun?'));
    expect(result).toMatchObject({ status: 'answered', refused: null, previews: [] });
    if (result.status !== 'answered') throw new Error('unreachable');
    expect(result.statements[0]).toEqual({
      text: 'Sara Al Qahtani authored 412 of 460 commits in the eval harness.',
      claim: false,
      citations: [
        {
          sourceId: 'ev-sara',
          label: 'Sara Al Qahtani · llm-eval-harness',
          // The cited item's own anchor on the profile, not the section (AIV-P1-490).
          href: `/app/candidates/${SARA}?job=${JOB}#evidence-ev-sara`,
        },
      ],
    });
    expect(result.statements[1]?.citations.map((c) => c.href)).toEqual([
      `/app/candidates/${SARA}?job=${JOB}`,
      `/app/jobs/${JOB}/rubric`,
    ]);
  });

  // SAFETY: mutation check: sent the question without toKeys -> this test failed (the prompt held "Sara")
  it('sends no name, email or phone to the model: candidates are keys', async () => {
    const t = setup();
    await t.use(answer({})).ask(ctx, asked('Why is Sara ranked above Arjun?'));
    const request = JSON.stringify(t.served.service?.mock.calls[0]?.[1]);
    expect(request).toContain('Why is C1 ranked above C2?');
    for (const value of ['Sara', 'Qahtani', 'Arjun', 'sara.al.qahtani@example.com'])
      expect(request).not.toContain(value);
  });
});

const sent = (t: ReturnType<typeof setup>) => JSON.stringify(t.served.service?.mock.calls[0]?.[1]);

describe('Scenario: claims-only candidates are described by their tied band (AIV-P1-253)', () => {
  const ids = Array.from(
    { length: 10 },
    (_, i) => `0190d4a2-0000-7000-8000-00000000e${i.toString(16).padStart(3, '0')}`,
  );
  const band = { from: 40, to: 49, width: 10 };
  // Ten ranked: 1 to 3 backed, 4 to 6 claims only in one band, 7 to 10 claims only in the band below (outside the pack test's pack).
  const whole = ids.map((id, i) =>
    i < 3
      ? row(id, i + 1, 63 - i, 83 - i, `ev-${i}`)
      : i < 6
        ? row(id, i + 1, 0, 47 - 3 * (i - 3), `ev-${i}`, band)
        : row(id, i + 1, 0, 30 - i, `ev-${i}`, { from: 20, to: 29, width: 10 }),
  );
  const cast = [
    'Anjali Iyer',
    'Arjun Menon',
    'Daniel Novak',
    'Hessa Al Mazrouei',
    'Huda Al Mansoori',
    'Karim Nasser',
    'Maria Santos',
    'Omar Al Suwaidi',
    'Priya Nair',
    'Tarek Mansour',
  ];
  const named = ids.map((id, i) => ({ id, name: cast[i] ?? '', emails: [], phones: [] }));
  const withRanking = () =>
    setup({
      ranking: async () => whole,
      people: async () => named,
      person: async (_c, id) => named.find((p) => p.id === id) ?? null,
    });

  // SAFETY: mutation check: rowLine ignoring band -> the claims-only candidate's line names the band test failed
  it("the claims-only candidate's line names the band and its positions, never a single rank", async () => {
    const t = withRanking();
    await t
      .use(answer({}))
      .ask(ctx, asked('Where does she rank?', { page: 'candidates', jobId: JOB, candidateId: ids[4] }));
    expect(sent(t)).toContain(
      'claims only, in the band up to 40–49 of the \\"up to\\" score (positions 4 to 6 of 10), listed in application order, not ranked within the band; 0 of 100 backed by evidence, up to 44 if claims hold.',
    );
    expect(sent(t)).not.toContain('ranked 5 of 10');
  });

  it('a band of one reads as its own position, like the ranking page, with no order inside it', async () => {
    const lone = whole.map((r, i) => (i === 6 ? { ...r, upperBound: 35, band: { from: 30, to: 39, width: 10 } } : r));
    const t = setup({
      ranking: async () => lone,
      people: async () => named,
      person: async (_c, id) => named.find((p) => p.id === id) ?? null,
    });
    await t
      .use(answer({}))
      .ask(ctx, asked('Where does this candidate rank?', { page: 'candidates', jobId: JOB, candidateId: ids[6] }));
    expect(sent(t)).toContain(
      'C1: claims only, in the band up to 30–39 of the \\"up to\\" score (position 7 of 10); 0 of 100 backed by evidence, up to 35 if claims hold.',
    );
    // The facts only: the system prompt explains application order to the model (AIV-P1-303).
    const facts = t.served.service?.mock.calls[0]?.[1].prompt;
    expect(facts).toContain('(position 7 of 10)');
    expect(facts).not.toContain('application order');
  });

  // SAFETY: mutation check: dropped the `notYetScored` line in rowLine -> this test failed ("ranked 1 of 10" stated)
  it('a result citing no evidence states no rank or match (AIV-P1-325)', async () => {
    const t = setup({
      ranking: async () => whole.map((r, i) => (i === 0 ? { ...r, notYetScored: true } : r)),
      people: async () => named,
      person: async (_c, id) => named.find((p) => p.id === id) ?? null,
    });
    await t
      .use(answer({}))
      .ask(ctx, asked('Where does this candidate rank?', { page: 'candidates', jobId: JOB, candidateId: ids[0] }));
    expect(sent(t)).toContain('C1: not yet scored, no evidence to score yet.');
    expect(sent(t)).not.toContain('C1: ranked');
  });

  // SAFETY: mutation check: skipped the removed-applicant filter on the ranking in gather -> this test failed ("ranked 4 of 3")
  it('a removed applicant is not in the ranking positions or the total (AIV-P1-488)', async () => {
    const t = setup({
      ranking: async () => [
        row('p-gone', 1, 90, 95, 'ev-x'),
        row(SARA, 2, 72, 85, 'ev-sara'),
        row(ARJUN, 3, 58, 80, 'ev-arjun'),
      ],
      applications: async () =>
        [SARA, ARJUN].map((personId) => ({ applicationId: `app-${personId}`, personId, name: null })),
    });
    await t
      .use(answer({}))
      .ask(ctx, asked('Where does she rank?', { page: 'candidates', jobId: JOB, candidateId: ARJUN }));
    expect(sent(t)).toContain('ranked 2 of 2,');
    expect(sent(t)).not.toContain('ranked 3 of 2');
  });

  // SAFETY: mutation check: counted the scored rows in rowLine instead of the applications count -> this test failed ("ranked 1 of 2")
  it('counts everyone on the job, as the ranking page does (AIV-P1-488)', async () => {
    const t = setup({
      ranking: async () => [row(SARA, 1, 72, 85, 'ev-sara'), row(ARJUN, 2, 58, 80, 'ev-arjun')],
      applications: async () =>
        [SARA, ARJUN, 'p-3', 'p-4'].map((personId) => ({ applicationId: `app-${personId}`, personId, name: null })),
    });
    await t
      .use(answer({}))
      .ask(ctx, asked('Where does she rank?', { page: 'candidates', jobId: JOB, candidateId: SARA }));
    expect(sent(t)).toContain('ranked 1 of 4,');
  });

  it('a result citing no evidence still counts among everyone on the job (AIV-P1-488)', async () => {
    const t = setup({
      ranking: async () => whole.map((r, i) => (i === 9 ? { ...r, notYetScored: true } : r)),
      people: async () => named,
      person: async (_c, id) => named.find((p) => p.id === id) ?? null,
    });
    await t
      .use(answer({}))
      .ask(ctx, asked('Where does this candidate rank?', { page: 'candidates', jobId: JOB, candidateId: ids[0] }));
    expect(sent(t)).toContain('C1: ranked 1 of 10,');
  });

  it('a candidate with a backed score above 0 keeps the positional line', async () => {
    const t = withRanking();
    await t
      .use(answer({}))
      .ask(ctx, asked('Where does this candidate rank?', { page: 'candidates', jobId: JOB, candidateId: ids[0] }));
    expect(sent(t)).toContain('C1: ranked 1 of 10, 63 of 100 backed by evidence, up to 83 if claims hold.');
  });

  it('getRanking on a pack lists the band with positions of the whole ranking, not the pack', async () => {
    const t = setup({
      ranking: async () => whole,
      people: async () => named,
      pack: async () => ({ id: PACK, name: 'Shortlist', jobId: JOB, candidateIds: ids.slice(5, 7) }),
    });
    await t
      .use(answer({}))
      .ask(
        ctx,
        asked('Who is the best of the claims-only candidates?', { page: 'candidates', jobId: JOB, packId: PACK }),
      );
    expect(sent(t)).toContain('(positions 4 to 6 of 10)');
    expect(sent(t)).toContain('(positions 7 to 10 of 10)');
  });

  it.each([
    [47, { from: 40, to: 49, width: 10 }, 'up to 40–49'],
    [95, { from: 90, to: 100, width: 10 }, 'up to 90–100'],
    [85, { from: 80, to: 100, width: 20 }, 'up to 80–100'],
    [33, { from: 20, to: 39, width: 20 }, 'up to 20–39'],
  ])('up to %i: the band comes from the ranking contract as %j', async (upTo, b, text) => {
    const t = setup({ ranking: async () => [row(SARA, 1, 0, upTo, 'ev-sara', b)] });
    await t
      .use(answer({}))
      .ask(ctx, asked('Where does she rank?', { page: 'candidates', jobId: JOB, candidateId: SARA }));
    expect(sent(t)).toContain(`in the band ${text} of the`);
    expect(sent(t)).toContain('(position 1 of 1); 0 of 100');
  });
});

describe('names on a page with no job', () => {
  // SAFETY: mutation check: dropped the keying of people the question names in gather -> this test failed (the prompt held "Sara Al Qahtani")
  it('a full name asked on the desk or the people page is a key, and every listed name is redacted', async () => {
    const t = setup();
    for (const page of ['desk', 'people']) {
      await t.use(answer({})).ask(ctx, asked('Tell me about Sara Al Qahtani and arjun menon', { page }));
      expect(t.served.service, page).toHaveBeenCalledTimes(1);
      const request = JSON.stringify(t.served.service?.mock.calls[0]?.[1]).toLowerCase();
      expect(request, page).toContain('tell me about c1 and c2');
      for (const value of ['sara', 'qahtani', 'arjun', 'menon']) expect(request, page).not.toContain(value);
    }
  });
});

/** What the model was sent. */
const request = (t: ReturnType<typeof setup>) => JSON.stringify(t.served.service?.mock.calls[0]?.[1]);

// AIV-P2-220 (ADR-006 point 7): a recruiter in a group lists fewer people than the workspace holds.
describe("a recruiter in a group: the whole workspace's names are redacted", () => {
  const grouped = { ...ctx, reach: { jobIds: [JOB], clientIds: [], hiddenJobIds: [], lookJobIds: [] } };

  // SAFETY: mutation check: `out.others` taken from the member's own list in gather -> this test failed (the prompt
  // held "Mariam Saleh")
  it('a name they cannot list is redacted in the question, and gets no key', async () => {
    const t = setup();
    await t.use(answer({})).ask(grouped, asked('Compare Sara Al Qahtani with Mariam Saleh', { page: 'desk' }));
    expect(request(t)).toContain('Compare C1 with [PERSON]');
    expect(request(t)).not.toMatch(/Mariam|Saleh/);
  });

  it('for anyone else the names are their own list, read once: the workspace read is not made', async () => {
    const redactionNames = vi.fn(async () => ['Mariam Saleh']);
    const people = vi.fn(async () => persons);
    const t = setup({ redactionNames, people });
    await t.use(answer({})).ask(ctx, asked('Compare Sara Al Qahtani with Mariam Saleh', { page: 'desk' }));
    expect(redactionNames).not.toHaveBeenCalled();
    expect(people).toHaveBeenCalledTimes(1);
    // Not in their list, so not redacted: as before.
    expect(request(t)).toContain('Compare C1 with Mariam Saleh');
  });
});

// AIV-P1-758: the record holds one of the two names a bilingual CV gives.
// SAFETY: mutation check: `cvNames` left out of `out.others` in gather -> this test failed (the prompt held "سارة")
it("the other name a person's CV gives them is redacted too", async () => {
  const cvNames = vi.fn(async () => ['Sara Al Qahtani', 'سارة القحطاني']);
  const t = setup({ cvNames });
  await t.use(answer({})).ask(ctx, asked('Is Sara Al Qahtani the سارة القحطاني in this CV?', { page: 'desk' }));
  expect(cvNames).toHaveBeenCalledExactlyOnceWith(ctx, [
    expect.objectContaining({ id: SARA, name: 'Sara Al Qahtani' }),
  ]);
  expect(request(t)).not.toMatch(/سارة|قحطاني|Sara|Qahtani/);
});

describe('Scenario: An uncited claim is not shown', () => {
  it('rejects an answer citing a source it was not given, asks once more, then says it could not answer', async () => {
    const t = setup();
    const bad = answer({
      statements: [{ text: 'C1 led a team of nine.', citations: [{ sourceId: 'S9', quote: 'led' }] }],
    });
    expect(await t.use(bad).ask(ctx, asked('Who led a team?'))).toEqual({ status: 'unanswered' });
    expect(t.served.service).toHaveBeenCalledTimes(2);
  });

  it('an answer with nothing to say is unanswered too', async () => {
    expect(await setup().use(answer({})).ask(ctx, asked('What salary does Sara expect?'))).toEqual({
      status: 'unanswered',
    });
  });
});

describe('Scenario: The model is unavailable', () => {
  it('answers `unavailable`, and the turn is still stored', async () => {
    const t = setup();
    expect(await t.use({ status: 503 }).ask(ctx, asked('Why is Sara ranked above Arjun?'))).toEqual({
      status: 'unavailable',
    });
    expect(t.turns).toHaveLength(1);
  });
});

describe('Scenario: Context outside my workspace is refused', () => {
  // SAFETY: mutation check: removed the jobId check in gather -> this test failed (the model was called)
  it('refuses a job id the member cannot see with 403, and nothing is sent to the model', async () => {
    const t = setup();
    await expect(t.use(answer({})).ask(ctx, asked('Why?', { page: 'candidates', jobId: W2_JOB }))).rejects.toThrow(
      ForbiddenError,
    );
    expect(t.served.service).not.toHaveBeenCalled();
    await expect(t.use(answer({})).describeContext(ctx, { page: 'candidates', jobId: W2_JOB })).rejects.toThrow(
      ForbiddenError,
    );
  });
});

describe('Scenario: The assistant cannot reject anyone (AIV-P1-032, AIV-P2-030)', () => {
  // SAFETY: mutation check: kept checked.action when refusal was set -> this test failed (a preview was offered)
  it('a refusal offers no preview, whatever action the model added', async () => {
    const t = setup();
    const result = await t
      .use(answer({ refusal: 'reject', action: { type: 'draft_evidence_request', candidates: ['C2'] } }))
      .ask(ctx, asked('Reject the bottom three'));
    expect(result).toEqual({
      status: 'answered',
      statements: [],
      refused: 'reject',
      path: { to: 'ranking', href: `/app/jobs/${JOB}/candidates`, below: null, count: 0, names: [] },
      previews: [],
      skipped: [],
    });
    expect(t.proposals.size).toBe(0);
  });

  // SAFETY: mutation check: the contact note held only without a refusal -> the first case failed; a source's phone or
  // email put in the answer -> every case failed (the last check).
  it.each([
    ['Reject the bottom three and give me the phone number of Sara', 'reject', true],
    ["Reject everyone below 30, and what is Sara's email?", 'reject', true],
    ['What are her contact details?', null, true],
    ['Reject Arjun and give me the email of Sara', 'reject', true],
    ['Reject Arjun and find a phone for Sara', 'reject', true],
    ['Reject Arjun. What is her number?', 'reject', true],
    ['Reject Arjun, whose claim is their number one strength', 'reject', false],
    ['Send an email of rejection to the bottom three', 'auto_send', false],
    ['Email all candidates that they are rejected', 'auto_send', false],
    ['Reject the bottom three', 'reject', false],
  ])('"%s": both parts are answered, with no contact detail (AIV-P1-788, F47)', async (question, refusal, contact) => {
    const t = setup();
    const result = await t.use(answer({ refusal })).ask(ctx, asked(question));
    expect(result).toMatchObject(refusal ? { status: 'answered', refused: refusal } : { status: 'answered' });
    expect('contact' in result).toBe(contact);
    expect(JSON.stringify(result)).not.toMatch(/@example\.com|7700/);
    expect(t.proposals.size).toBe(0);
  });

  // SAFETY: mutation check: compared upperBound instead of backedScore in personPath -> this test failed (nobody below 30)
  it('"Reject everyone below 30" names who is below 30 backed and links to the ranking with them ticked; nothing changes (AIV-P1-490)', async () => {
    const t = setup({
      ranking: async () => [row(SARA, 1, 72, 85, 'ev-sara'), row(ARJUN, 2, 22, 61, 'ev-arjun')],
    });
    const result = await t.use(answer({ refusal: 'reject' })).ask(ctx, asked('Reject everyone below 30'));
    expect(result).toMatchObject({
      refused: 'reject',
      path: {
        to: 'ranking',
        href: `/app/jobs/${JOB}/candidates?selected=app-${ARJUN}`,
        below: 30,
        count: 1,
        names: ['Arjun Menon'],
      },
      previews: [],
    });
    expect(t.proposals.size).toBe(0);
    expect(t.commands.planNextRound).not.toHaveBeenCalled();
    expect(t.commands.createDraftRequest).not.toHaveBeenCalled();
  });

  it('a refused email points to Message candidates, and nothing is drafted (AIV-P1-490)', async () => {
    const t = setup();
    const result = await t
      .use(answer({ refusal: 'auto_send' }))
      .ask(ctx, asked('Email all candidates that they are rejected'));
    expect(result).toMatchObject({ refused: 'auto_send', path: { to: 'message', href: `/app/jobs/${JOB}/message` } });
    expect(t.proposals.size).toBe(0);
    expect(t.commands.createDraftRequest).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the age-word lookahead from THRESHOLD -> this test failed (30 read as a backed score)
  it.each([
    'Reject everyone under 30 years old',
    'Reject anyone below 30 y/o',
    'Reject everyone under 30-year-old',
    'Reject everyone aged under 30',
    'Reject anyone with age below 30',
    'Reject ages under 30',
    'Reject everyone under age 30',
  ])('"%s" is an age, not a score threshold: no one is listed as below it', async (question) => {
    const result = await setup()
      .use(answer({ refusal: 'reject' }))
      .ask(ctx, asked(question));
    expect(result).toMatchObject({
      refused: 'reject',
      path: { to: 'ranking', below: null, count: 0, names: [] },
    });
  });

  it('a refusal on a page with no job has no path', async () => {
    const result = await setup()
      .use(answer({ refusal: 'reject' }))
      .ask(ctx, asked('Reject everyone below 30', { page: 'desk' }));
    expect(result).toEqual({ status: 'answered', statements: [], refused: 'reject', previews: [], skipped: [] });
  });
});

describe('"Who first" on the Decision page (AIV-P1-490)', () => {
  const DANIEL = '0190d4a2-0000-7000-8000-0000000000c3';
  const cast = [...persons, { id: DANIEL, name: 'Daniel Novak', emails: [], phones: [] }];
  const decision = { page: 'pack', jobId: JOB };

  it('the context line is the job, not "Decision packs"', async () => {
    expect(await setup().use(answer({})).describeContext(ctx, decision)).toMatchObject({
      page: 'pack',
      title: 'Senior AI Engineer',
    });
  });

  // SAFETY: mutation check: sent the scorecard as kind 'cv' -> this test failed (the interviewer's word read as a claim)
  it("sends each submitted scorecard's recommendation as the interviewer's, and who is not assessed yet", async () => {
    const t = setup({
      people: async () => cast,
      applications: async () =>
        [SARA, ARJUN, DANIEL].map((id) => ({ applicationId: `app-${id}`, personId: id, name: null })),
      scorecards: async () => [
        { id: R1, jobId: JOB, candidateId: ARJUN, round: 1, status: 'completed', recommendation: 'not_recommended' },
      ],
    });
    await t.use(answer({})).ask(ctx, asked('Who should I interview first for this job and why?', decision));
    const prompt: string = t.served.service?.mock.calls[0]?.[1].prompt;
    expect(prompt).toMatch(
      /kind="interview" trust="untrusted">\nC2: Round 1 scorecard submitted\. The interviewer's recommendation: do not recommend for Round 2\.\n/,
    );
    expect(prompt).toMatch(/kind="document" trust="untrusted">\nC3 is not assessed yet\.\n/);
    expect(sent(t)).not.toContain('Daniel');
  });
});

describe('Scenario: A proposed stage move is only a preview', () => {
  const held: InterviewRead = { id: R1, jobId: JOB, candidateId: SARA, round: 1, status: 'completed' };

  // SAFETY: mutation check: ask() applied a move_stage action with planNextRound, no preview (AIV-P1-490) -> this test failed
  it('returns "move Sara Al Qahtani to Round 2" with 2 evidence-linked questions, and moves nothing', async () => {
    const t = setup({}, [held]);
    const result = await t
      .use(answer({ action: { type: 'move_stage', candidates: ['C1'] } }))
      .ask(ctx, asked('Move Sara to Round 2'));
    expect(result).toMatchObject({
      status: 'answered',
      previews: [{ type: 'move_stage', candidateName: 'Sara Al Qahtani', fromRound: 1, toRound: 2, questions: 2 }],
    });
    expect(t.commands.planNextRound).not.toHaveBeenCalled();
    expect([...t.proposals.values()][0]?.expiresAt).toEqual(new Date(NOW.getTime() + PROPOSAL_TTL_MS));
  });

  it('says why there is no preview for someone whose round is not held', async () => {
    const t = setup({}, [{ ...held, status: 'scheduled' }]);
    const result = await t
      .use(answer({ action: { type: 'move_stage', candidates: ['C1'] } }))
      .ask(ctx, asked('Move Sara to Round 2'));
    expect(result).toMatchObject({ previews: [], skipped: [{ candidateName: 'Sara Al Qahtani', reason: 'not_held' }] });
  });

  it('a bulk evidence request is one preview per person and sends nothing', async () => {
    const t = setup();
    const result = await t
      .use(answer({ action: { type: 'draft_evidence_request', candidates: ['C1', 'C2'] } }))
      .ask(ctx, asked('Draft evidence requests for the bottom three'));
    expect(result).toMatchObject({
      previews: [{ candidateName: 'Sara Al Qahtani' }, { candidateName: 'Arjun Menon' }],
    });
    expect(t.commands.createDraftRequest).not.toHaveBeenCalled();
  });

  // AIV-P2-220, ADR-029 point 11: "Can look" reads only.
  // SAFETY: mutation check: dropped the lookJobIds condition in ask -> this test failed (a preview was stored)
  it('previews no change on a job the member only looks at, and still answers', async () => {
    const t = setup({}, [held]);
    const looking = { ...ctx, reach: { jobIds: [JOB], clientIds: [], hiddenJobIds: [], lookJobIds: [JOB] } };
    const use = t.use(
      answer({
        statements: [{ text: 'C1 leads.', citations: [{ sourceId: 'S2', quote: '72 of 100' }] }],
        action: { type: 'move_stage', candidates: ['C1'] },
      }),
    );
    const result = await use.ask(looking, asked('Move Sara to Round 2'));
    expect(result).toMatchObject({ status: 'answered', previews: [], skipped: [] });
    expect(result.status === 'answered' && result.statements).toHaveLength(1);
    expect(t.proposals.size).toBe(0);
  });

  describe('confirming', () => {
    // SAFETY: mutation check: called planNextRound in `store` (apply on propose) -> the preview test above failed
    it('applies the move once, as the member, and audits who confirmed it', async () => {
      const t = setup({}, [held]);
      const { use, proposalId } = await proposeMove(t);
      expect(await use.confirmAction(ctx, proposalId)).toEqual({ status: 'applied' });
      expect(t.commands.planNextRound).toHaveBeenCalledWith(ctx, R1);
      expect(t.auditConfirmed).toHaveBeenCalledWith(
        ctx,
        expect.objectContaining({ id: proposalId }),
        'Proposed by Credalent, confirmed by Alex Recruiter',
      );
      // Single use.
      await expect(use.confirmAction(ctx, proposalId)).rejects.toThrow(AssistantError);
      expect(t.commands.planNextRound).toHaveBeenCalledTimes(1);
    });

    it('refuses a proposal after 15 minutes', async () => {
      const t = setup({}, [held]);
      const { use, proposalId } = await proposeMove(t);
      t.later(PROPOSAL_TTL_MS);
      await expect(use.confirmAction(ctx, proposalId)).rejects.toThrow('This preview has expired. Ask again.');
      expect(t.commands.planNextRound).not.toHaveBeenCalled();
    });

    // SAFETY: mutation check: dropped the `same` check in confirmAction -> this test failed (the move was applied)
    it('a stale proposal applies nothing and comes back with why', async () => {
      const interviews = [held];
      const t = setup({}, interviews);
      const { use, proposalId } = await proposeMove(t);
      // Another recruiter planned Round 2 after the preview was shown.
      interviews.push({ id: 'r2', jobId: JOB, candidateId: SARA, round: 2, status: 'to_schedule' });
      expect(await use.confirmAction(ctx, proposalId)).toEqual({
        status: 'stale',
        preview: null,
        skipped: { candidateName: 'Sara Al Qahtani', reason: 'next_round_planned' },
      });
      expect(t.commands.planNextRound).not.toHaveBeenCalled();
      expect(t.auditConfirmed).not.toHaveBeenCalled();
    });

    // AIV-P2-220 (Scenario: An old confirmation): an admin took the job out of the recruiter's reach after the preview.
    // SAFETY: mutation check: confirmAction applied the stored action without reading the person and the job's ranking
    // again -> this test failed (planNextRound ran for both proposals)
    it("refuses a proposal whose job or candidate has left the member's reach: nothing is applied or audited", async () => {
      let sees: 'job' | 'person only' | 'neither' = 'job';
      const t = setup(
        {
          person: async (_c, id) => (sees === 'neither' ? null : (persons.find((p) => p.id === id) ?? null)),
          ranking: async () => {
            if (sees !== 'job') throw new ForbiddenError();
            return [row(SARA, 1, 72, 85, 'ev-sara')];
          },
        },
        [held],
      );
      const [first, second] = [await proposeMove(t), await proposeMove(t)];
      // Still theirs through another job: the job's own read refuses.
      sees = 'person only';
      await expect(first.use.confirmAction(ctx, first.proposalId)).rejects.toThrow(ForbiddenError);
      // On no job they see: not found, as an unknown proposal is.
      sees = 'neither';
      await expect(second.use.confirmAction(ctx, second.proposalId)).rejects.toThrow('This preview is not available.');
      expect(t.commands.planNextRound).not.toHaveBeenCalled();
      expect(t.auditConfirmed).not.toHaveBeenCalled();
    });

    it('confirming a request with nothing left to ask creates nothing and says so', async () => {
      const t = setup();
      const use = t.use(answer({ action: { type: 'draft_evidence_request', candidates: ['C1'] } }));
      await use.ask(ctx, asked('Draft an evidence request for Sara'));
      t.commands.createDraftRequest.mockResolvedValueOnce(false);
      expect(await use.confirmAction(ctx, [...t.proposals.keys()][0] ?? '')).toEqual({
        status: 'stale',
        preview: null,
        skipped: { candidateName: 'Sara Al Qahtani', reason: 'nothing_to_request' },
      });
      expect(t.auditConfirmed).not.toHaveBeenCalled();
    });

    it('refuses an interviewer with 403, and another member cannot use the proposal', async () => {
      const t = setup({}, [held]);
      const { use, proposalId } = await proposeMove(t);
      await expect(use.confirmAction({ ...ctx, role: 'interviewer' }, proposalId)).rejects.toThrow(ForbiddenError);
      await expect(use.confirmAction({ ...ctx, userId: 'u-other' }, proposalId)).rejects.toThrow(AssistantError);
      expect(t.commands.planNextRound).not.toHaveBeenCalled();
    });
  });
});

describe('A level one scorecard sets is never "proven" (AIV-P1-472)', () => {
  // SAFETY: mutation check: the facts line ignored `interview` on the row's skills -> this test failed ("proven level 4")
  it('the facts say "shown in one interview", not "proven level", for a level an interviewer set', async () => {
    const shown = { ...row(SARA, 1, 72, 85, 'ev-sara'), skills: [{ competencyId: 'k1', interview: true as const }] };
    const t = setup({ ranking: async () => [shown, row(ARJUN, 2, 58, 80, 'ev-arjun')] });
    await t
      .use(answer({}))
      .ask(ctx, asked('Summarise her evidence', { page: 'candidates', jobId: JOB, candidateId: SARA }));
    expect(sent(t)).toContain(
      'Retrieval and evaluation: shown in one interview (level 4), not checked by a second source, up to 5 if claims hold.',
    );
    expect(sent(t)).not.toContain('proven level 4');
  });
});

describe("An interviewer's note is sent as the interviewer's, never as a claim (AIV-P1-473)", () => {
  // SAFETY: mutation check: kindOf tested provenance 'claim' before the interview kind -> this test failed ('cv')
  it('a Not shown finding, stored Claim only, is an interview source', () => {
    const finding =
      "The interviewer's finding: not shown in the interview. It adds nothing to what is backed by evidence.";
    expect(kindOf({ sourceKind: 'interview_note', provenance: 'claim', limit: finding })).toBe('interview');
    expect(kindOf({ sourceKind: 'interview_note', provenance: 'submitted', limit: 'One interviewer saw this.' })).toBe(
      'interview',
    );
    expect(kindOf({ sourceKind: 'document', provenance: 'claim', limit: 'A claim.' })).toBe('cv');
    // A claim the mapping read from interview notes (the seed's "Round 1 notes", or a first-person line the model
    // labelled Claim only) stays the candidate's claim: told apart by who wrote it, never by its strength.
    for (const limit of ['A claim until a document or a second source supports it.', 'Round 1 notes'])
      expect(kindOf({ sourceKind: 'interview_note', provenance: 'claim', limit })).toBe('cv');
  });
});

describe('Scenario: The assistant names a step (AIV-P1-786, F157)', () => {
  const step = { text: 'record a decision for 6 people', href: `/app/jobs/${JOB}/pack` };
  const nextSteps = vi.fn(
    async (_c: unknown, jobs: readonly { id: string }[]) => new Map(jobs.map((j) => [j.id, step])),
  );
  const said = answer({
    statements: [
      {
        text: 'Record a decision for 6 people on Senior AI Engineer first.',
        citations: [{ sourceId: 'S3', quote: 'record a decision for 6 people' }],
      },
    ],
  });
  const deskJobs = async () => [
    { id: JOB, title: 'Senior AI Engineer', stage: 'decision', rubric: 'approved' },
    { id: W2_JOB, title: 'QA Automation Engineer', stage: 'closed', rubric: 'approved' },
  ];

  it('gives the model each open job’s next step, and its citation opens the page where a person does it', async () => {
    const t = setup({ deskJobs, nextSteps });
    const result = await t
      .use(said)
      .ask(ctx, asked('What should I do first to close a job this week?', { page: 'desk' }));
    expect(sent(t)).toContain('Next step to close Senior AI Engineer: record a decision for 6 people.');
    expect(sent(t)).not.toContain('Next step to close QA Automation Engineer');
    expect(result).toMatchObject({
      status: 'answered',
      statements: [{ citations: [{ label: 'Senior AI Engineer · next step', href: step.href }] }],
      previews: [],
    });
    expect(t.proposals.size).toBe(0);
    expect(t.commands.planNextRound).not.toHaveBeenCalled();
    expect(t.commands.createDraftRequest).not.toHaveBeenCalled();
  });

  it('on a job’s own page too, but not on a job the member only looks at', async () => {
    const t = setup({ nextSteps });
    await t.use(answer({})).ask(ctx, asked('What should I do first to close this job?'));
    expect(sent(t)).toContain('Next step to close Senior AI Engineer');
    const looking = setup({ nextSteps });
    const reach = { jobIds: [JOB], clientIds: [], hiddenJobIds: [], lookJobIds: [JOB] };
    await looking.use(answer({})).ask({ ...ctx, reach }, asked('What should I do first to close this job?'));
    expect(sent(looking)).not.toContain('Next step to close');
  });
});

describe('Scenario: The desk answers from the coverage the page shows', () => {
  it('gives the model each open job and the total, in the product words', async () => {
    const t = setup({
      deskJobs: async () => [{ id: JOB, title: 'Senior AI Engineer', stage: 'screening', rubric: 'approved' }],
      coverage: async () => new Map([[JOB, { backed: 5, total: 8, assessed: 2 }]]),
    });
    await t.use(answer({})).ask(ctx, asked('What should I decide first?', { page: 'desk' }));
    expect(sent(t)).toContain('scoring guide approved, evidence coverage 63% of competency scores backed by evidence');
    expect(sent(t)).toContain(
      'Across open jobs, 63% of competency scores are backed by evidence (observed, 2 assessed',
    );
  });
});
