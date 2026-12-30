import { createAiClient, fakeProvider, memoryTokenBudget } from '@credalent/ai';
import type { EvidenceItemView } from '@credalent/evidence';
import { log } from '@credalent/observability';
import { ForbiddenError, type InWorkspace, type WorkspaceContext } from '@credalent/workspaces';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecordedView } from '../domain/calibration.ts';
import { draftSeal } from '../infrastructure/calibration.ts';
import type { RankingRow } from './assessment.ts';
import { calibrationUseCases, type CalibrationPorts, type CalibrationStore, type DraftedViews } from './calibration.ts';

// Feature: Calibrate with AI (AIV-P2-142). Synthetic cast only (docs/00-product/personas.md): Senior AI Engineer's six,
// with Rana Malik at #6 and Daniel Novak at #4. The model is the fake provider behind the real client, so the schema
// and the citation check are the product's own.
const JOB = 'job-sae';
const uuid = (n: number) => `0190d4a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const CALIBRATION = uuid(100);
const SIX = [1, 2, 3, 4, 5, 6].map(uuid);
const [SARA = '', ARJUN = '', HUDA = '', DANIEL = '', OMAR = '', RANA = ''] = SIX;
const NAMES: Record<string, string> = {
  [SARA]: 'Sara Al Qahtani',
  [ARJUN]: 'Arjun Menon',
  [HUDA]: 'Huda Al Mansoori',
  [DANIEL]: 'Daniel Novak',
  [OMAR]: 'Omar Al Suwaidi',
  [RANA]: 'Rana Malik',
};
const LAYLA = { userId: 'layla', workspaceId: 'w1', role: 'recruiter', tx: {} } as unknown as WorkspaceContext;
const HASSAN = { ...LAYLA, userId: 'hassan', role: 'hiring_owner' } as WorkspaceContext;
const DANIEL_REYES = { ...LAYLA, userId: 'daniel-reyes', role: 'interviewer' } as WorkspaceContext;
const LAYLAS_REASON = 'Led a product decision with clear results the CV undersells';

const row = (candidateId: string, rank: number) =>
  ({
    candidateId,
    rank,
    backedScore: 60,
    upperBound: 80,
    skills: [{ competencyId: 'c-python', weightPercent: 60, levelNeeded: 3, proven: 3, claimed: 4 }],
  }) as unknown as RankingRow;

const item = (candidateId: string, excerpt: string): EvidenceItemView =>
  ({
    id: `item-${candidateId}`,
    candidateId,
    excerpt,
    strength: 'strong',
    provenance: 'corroborated',
    source: { kind: 'repository', label: 'rag-service' },
    competencies: [{ jobId: JOB, competencyId: 'c-python', level: 3 }],
  }) as unknown as EvidenceItemView;
// Each person's own words in the source: the client replaces the name before the model reads it (AIV-P1-080).
const marker = (id: string) => `(#k${SIX.indexOf(id) + 1})`;
const excerptOf = (id: string) => `${NAMES[id]} authored 301 of 340 commits to rag-service ${marker(id)}.`;

const answer = (view: string, reason: string | null, sourceId = 'S1', quote = '301 of 340 commits') =>
  JSON.stringify({ draft: { view, reason, citations: [{ sourceId, quote }] } });

function setup(
  options: {
    fixtures?: { when: string; completion: string }[];
    failures?: number[];
    views?: RecordedView[];
    /** A second source holding the same words. */
    second?: boolean;
  } = {},
) {
  // The fake's mock models keep each request as the model received it, sources redacted and wrapped.
  const models: { doGenerateCalls: { prompt: unknown }[] }[] = [];
  const base = fakeProvider({
    fixtures: options.fixtures ?? SIX.map((id) => ({ when: marker(id), completion: answer('agree', null) })),
    ...(options.failures && { failures: options.failures }),
  });
  const provider = {
    ...base,
    languageModel: (deployment: string) => {
      const model = base.languageModel(deployment);
      models.push(model as unknown as (typeof models)[number]);
      return model;
    },
  };
  const prompts = () => models.flatMap((m) => m.doGenerateCalls.map((call) => JSON.stringify(call.prompt)));
  const ai = createAiClient({ provider, budget: memoryTokenBudget(), sleep: async () => undefined });
  const upserts: unknown[] = [];
  const audits: unknown[] = [];
  const order: string[] = [];
  const store: CalibrationStore = {
    forVersion: async () => ({ id: CALIBRATION, jobId: JOB, rubricVersionId: 'rubric-v2', candidateIds: SIX }),
    byId: async () => ({ id: CALIBRATION, jobId: JOB, rubricVersionId: 'rubric-v2', candidateIds: SIX }),
    insert: async () => undefined,
    views: async () => options.views ?? [],
    upsertView: async (r) => void (upserts.push(r), order.push('view')),
  };
  const ports: CalibrationPorts = {
    authorize: async (ctx, action) => {
      if (ctx.role === 'interviewer' && action === 'calibration.record') throw new ForbiddenError();
    },
    rankingJob: async () => ({ resource: { jobId: JOB, clientId: null }, approvedVersionId: 'rubric-v2' }),
    newId: () => 'id',
    now: () => new Date('2026-12-10T09:00:00.000Z'),
    listRanking: async () => ({
      status: 'ranked',
      rubricVersionId: 'rubric-v2',
      rows: SIX.map((id, i) => row(id, i + 1)),
    }),
    calibrationFor: () => store,
    auditView: async (_ctx, candidateId, after) => void (audits.push({ candidateId, ...after }), order.push('audit')),
    draft: {
      ai,
      approvedRubric: async () => ({ id: 'rubric-v2', competencies: [{ id: 'c-python', name: 'Python services' }] }),
      evidence: async (_ctx, candidateId) => {
        const first = item(candidateId, excerptOf(candidateId));
        return options.second ? [first, { ...first, id: `copy-${candidateId}` }] : [first];
      },
      identifiersOf: async (_ctx, candidateId) => ({ names: [NAMES[candidateId] ?? ''], emails: [], phones: [] }),
      jobTitle: async () => 'Senior AI Engineer',
      seal: draftSeal('a synthetic seal secret of at least thirty-two characters'),
    },
  };
  return { calibration: calibrationUseCases(ports), prompts, upserts, audits, order };
}

// Each step of the use case in the one fake transaction (AIV-P1-169).
const as =
  (ctx: WorkspaceContext): InWorkspace =>
  (work) =>
    work(ctx);

const drafted = (result: DraftedViews | null) => {
  if (result?.status !== 'drafted') throw new Error(`not drafted: ${result?.status}`);
  return new Map(result.drafts.map((d) => [d.candidateId, d.draft]));
};

afterEach(() => vi.restoreAllMocks());

// What Rana's card cites when the answer cites these lines, with her words held by two sources.
const cites = async (citations: { sourceId: string; quote: string }[]) => {
  const { calibration } = setup({
    second: true,
    fixtures: SIX.map((id) => ({
      when: marker(id),
      completion: JSON.stringify({ draft: { view: 'agree', reason: null, citations } }),
    })),
  });
  return drafted(await calibration.draftCalibration(as(LAYLA), JOB))
    .get(RANA)
    ?.citations.map((c) => [c.itemId, c.quote]);
};

describe('Scenario: Draft and confirm all', () => {
  // SAFETY: mutation check: draftCalibration upserted each draft as ai_draft before returning -> this test failed
  it("drafts the six, each citing that candidate's evidence, and stores and audits nothing", async () => {
    const { calibration, upserts, audits } = setup();
    const drafts = drafted(await calibration.draftCalibration(as(LAYLA), JOB));
    expect([...drafts.keys()]).toEqual(SIX);
    expect(drafts.get(RANA)).toMatchObject({
      view: 'agree',
      reason: null,
      citations: [{ itemId: `item-${RANA}`, label: 'rag-service', quote: '301 of 340 commits' }],
    });
    expect([upserts, audits]).toEqual([[], []]);
  });

  it('AIV-P1-776: lists a line once, however often the answer cites it', async () => {
    const citation = { sourceId: 'S1', quote: '301 of 340 commits' };
    const { calibration } = setup({
      fixtures: SIX.map((id) => ({
        when: marker(id),
        completion: JSON.stringify({ draft: { view: 'agree', reason: null, citations: [citation, citation] } }),
      })),
    });
    const drafts = drafted(await calibration.draftCalibration(as(LAYLA), JOB));
    expect(drafts.get(RANA)?.citations).toHaveLength(1);
  });

  it('AIV-P1-776: one line held by two sources is cited from the first', async () => {
    const quote = '301 of 340 commits';
    expect(
      await cites([
        { sourceId: 'S1', quote },
        { sourceId: 'S2', quote },
      ]),
    ).toEqual([[`item-${RANA}`, quote]]);
  });

  it('AIV-P1-776: a quote wholly inside another from the same source is shown once', async () => {
    const short = '301 of 340 commits';
    const long = '301 of 340 commits to rag-service';
    expect(
      await cites([
        { sourceId: 'S1', quote: short },
        { sourceId: 'S1', quote: long },
      ]),
    ).toEqual([[`item-${RANA}`, long]]);
    expect(
      await cites([
        { sourceId: 'S1', quote: long },
        { sourceId: 'S2', quote: short },
      ]),
    ).toHaveLength(2);
  });

  // SAFETY: mutation check: recordViews audited each view right after writing it -> this test failed (the order was
  // view, audit, view, audit, ...)
  it('Confirm all stores each unchanged draft as ai_draft, the person its actor, every audit entry after every write', async () => {
    const { calibration, upserts, audits, order } = setup();
    const drafts = drafted(await calibration.draftCalibration(as(LAYLA), JOB));
    await calibration.recordViews(
      LAYLA,
      [...drafts].map(([candidateId, draft]) => ({
        calibrationId: CALIBRATION,
        candidateId,
        view: draft?.view ?? 'agree',
        draft: draft?.seal ?? null,
      })),
    );
    expect(upserts).toEqual(SIX.map(() => expect.objectContaining({ userId: 'layla', origin: 'ai_draft' })));
    expect(audits).toEqual(SIX.map((candidateId) => expect.objectContaining({ candidateId, origin: 'ai_draft' })));
    expect(order).toEqual([...SIX.map(() => 'view'), ...SIX.map(() => 'audit')]);
  });
});

describe("Scenario: Editing one draft makes it a person's view (the server sets origin)", () => {
  // SAFETY: mutation check: recordView set ai_draft whenever a seal was sent (`input.draft ? 'ai_draft' : 'person'`)
  // -> this test failed (the forged and the edited views were stored as ai_draft)
  it("stores person for an edited view or reason, a forged seal, or another person's seal", async () => {
    const { calibration, upserts } = setup({
      fixtures: [
        { when: marker(RANA), completion: answer('higher', 'Repository work beyond the credited level.') },
        ...SIX.map((id) => ({ when: marker(id), completion: answer('agree', null) })),
      ],
    });
    const drafts = drafted(await calibration.draftCalibration(as(LAYLA), JOB));
    const rana = drafts.get(RANA);
    const arjun = drafts.get(ARJUN);
    if (!rana || !arjun) throw new Error('no draft');
    const record = (
      ctx: WorkspaceContext,
      candidateId: string,
      view: 'agree' | 'higher',
      reason: string | null,
      seal: string,
    ) => calibration.recordView(ctx, { calibrationId: CALIBRATION, candidateId, view, reason, draft: seal });
    await record(LAYLA, RANA, 'higher', LAYLAS_REASON, rana.seal); // reason edited
    await record(LAYLA, ARJUN, 'higher', LAYLAS_REASON, arjun.seal); // view edited
    await record(LAYLA, SARA, 'agree', null, 'Zm9yZ2Vk'); // a seal the server never made
    await record(HASSAN, HUDA, 'agree', null, drafts.get(HUDA)?.seal ?? ''); // Layla's seal, sent by Hassan
    await record(LAYLA, OMAR, 'agree', null, drafts.get(OMAR)?.seal ?? ''); // unchanged
    expect(upserts.map((u) => (u as { origin: string }).origin)).toEqual([
      'person',
      'person',
      'person',
      'person',
      'ai_draft',
    ]);
  });
});

describe('Scenario: A rejected citation blanks only that card', () => {
  // SAFETY: mutation check: checkOutput returned the parsed answer without its citation check -> this test failed
  // (Daniel Novak's card had a draft citing S7)
  it('a draft citing an evidence id that does not exist for Daniel Novak is dropped; the other five keep theirs', async () => {
    const { calibration } = setup({
      fixtures: [
        { when: marker(DANIEL), completion: answer('higher', 'Evidence of another candidate.', 'S7', 'anything') },
        ...SIX.map((id) => ({ when: marker(id), completion: answer('agree', null) })),
      ],
    });
    const warn = vi.spyOn(log, 'warn');
    const drafts = drafted(await calibration.draftCalibration(as(LAYLA), JOB));
    expect(drafts.get(DANIEL)).toBeNull();
    expect(SIX.filter((id) => drafts.get(id))).toEqual(SIX.filter((id) => id !== DANIEL));
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/Daniel|Novak|another candidate/);
  });
});

describe('Scenario: The whole task fails', () => {
  it('a provider error for every candidate gives failed and stores nothing', async () => {
    const { calibration, upserts } = setup({ fixtures: [], failures: Array(30).fill(400) });
    expect(await calibration.draftCalibration(as(LAYLA), JOB)).toEqual({ status: 'failed' });
    expect(upserts).toEqual([]);
  });
});

describe('Scenario: Each person drafts their own, and the prompt carries no names', () => {
  it("the prompt holds no one's view or reason and no candidate name, and the evidence is marked as data", async () => {
    const views = [{ userId: 'layla', candidateId: RANA, view: 'higher', reason: LAYLAS_REASON, origin: 'person' }];
    const { calibration, prompts } = setup({ views: views as RecordedView[] });
    drafted(await calibration.draftCalibration(as(HASSAN), JOB));
    expect(prompts()).toHaveLength(6);
    for (const prompt of prompts()) {
      expect(prompt).not.toContain(LAYLAS_REASON);
      for (const name of Object.values(NAMES)) expect(prompt).not.toContain(name);
      expect(prompt).toContain('trust=\\"untrusted\\"');
    }
  });
});

describe('Scenario: Only people on the job', () => {
  // SAFETY: mutation check: prepareDraft read the job with rankingJob alone, no `onJob` authorisation -> this test failed
  it('an interviewer is refused before any model call, and nothing is stored', async () => {
    const { calibration, prompts, upserts } = setup();
    await expect(calibration.draftCalibration(as(DANIEL_REYES), JOB)).rejects.toBeInstanceOf(ForbiddenError);
    expect([prompts(), upserts]).toEqual([[], []]);
  });
});
