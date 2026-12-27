import { join } from 'node:path';
import { createAiClient, fakeProvider, memoryTokenBudget, type AiService } from '@credalent/ai';
import type { AssistantContract } from '@credalent/assistant';
import { ForbiddenError } from '@credalent/workspaces';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DUNE_CLAIM, FALCON_CLAIM, startGroupWeb, type GroupWeb } from './groupWebFixture.ts';

// AIV-P2-220 (ADR-029 point 11) against real PostgreSQL, as the non-owner aivera_app role: the assistant as the web app
// builds it (apps/web/src/server/assistant.ts), every read and command through the real modules. Only the model is a
// fake, answering what each test sets; `sent` is every prompt it was given. Layla Haddad is in "Falcon Pay desk", Rana
// in no group. Synthetic cast only (personas.md).

const web = vi.hoisted(() => ({
  db: (): unknown => null,
  identity: (): unknown => null,
  ai: (): unknown => null,
}));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    PILOT_MODE: 'off',
    APP_ENV: 'local',
    OUTBOUND: 'on',
    AUTH_URL: 'https://app.credalent.example',
    ADMIN_SECOND_FACTOR: 'off',
    NOTIFICATIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  }),
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({
  getDb: () => web.db(),
  getSideDb: () => web.db(),
  getProbeDb: () => web.db(),
}));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({
  getIdentity: () => web.identity(),
  getSessionUserId: async () => null,
  sessionProof: async () => null,
}));
vi.mock('../../../apps/web/src/server/ai.ts', () => ({
  getAi: () => web.ai(),
  aiOrUnavailable: () => web.ai(),
  warmAi: () => {},
}));

let g: GroupWeb;
let assistant: AssistantContract;
let reply = '';
const sent: string[] = [];
const service: AiService = async (_task, request) => {
  sent.push(request.prompt);
  return { output: reply, usage: { inputTokens: 900, outputTokens: 100 } };
};
const answer = (o: { statements?: unknown[]; action?: unknown }) =>
  JSON.stringify({ statements: o.statements ?? [], refusal: null, action: o.action ?? null });

const line = (userId: string, context: object) => g.as(userId, (ctx) => assistant.describeContext(ctx, context));
const ask = (userId: string, context: object, question = 'What should I look at first?') =>
  g.as(userId, (ctx) => assistant.ask(ctx, { context, question }));
/** What the model was sent for the question: the sources the page's reads gave this member. */
async function prompt(userId: string, context: object, question?: string) {
  sent.length = 0;
  reply = answer({});
  await ask(userId, context, question);
  return sent[0] ?? '';
}
const HIDDEN = /Dune|dispatch|Mariam|Noor/;
/** A prompt after its question line: the instructions and the sources. */
const rest = (text: string) => text.slice(text.indexOf('\n'));

beforeAll(async () => {
  const ai = createAiClient({ provider: fakeProvider(), budget: memoryTokenBudget(), service, sleep: async () => {} });
  web.ai = () => ai;
  g = await startGroupWeb(web);
  assistant = (await import(join(import.meta.dirname, '../../../apps/web/src/server/assistant.ts'))).getAssistant();
}, 600_000);

afterAll(() => g?.stop());

describe("Feature: The assistant follows a recruiter's group (AIV-P2-220)", () => {
  // SAFETY: mutation check: `memberReach` returning null for a recruiter in a group (workspaces context.ts) -> every
  // row of this outline failed (her counts were the whole workspace's, and "Dune dispatcher" reached the model)
  it.each([
    ['desk', 1, 2],
    ['jobs', 1, 2],
    ['inbox', 2, 3],
    ['people', 3, 5],
    ['interviews', 1, 2],
  ])(
    'Scenario Outline: Nothing hidden comes back. On %s she counts %i, a recruiter in no group %i',
    async (page, hers, everyone) => {
      expect((await line(g.layla, { page })).count).toBe(hers);
      expect((await line(g.rana, { page })).count).toBe(everyone);
      const mine = await prompt(g.layla, { page });
      expect(mine).not.toMatch(HIDDEN);
      if (page === 'desk') {
        expect(mine).toContain('Falcon engineer: stage');
        // The figure is worked out from her jobs only.
        expect(mine).toContain('(observed, 3 assessed applications)');
        const all = await prompt(g.rana, { page });
        expect(all).toContain('Dune dispatcher: stage');
        expect(all).toContain('(observed, 6 assessed applications)');
      }
    },
  );

  it("her own job's ranking answers with its applicants only, each cited line read on that job", async () => {
    expect(await line(g.layla, { page: 'candidates', jobId: g.f1 })).toMatchObject({
      title: 'Falcon engineer',
      count: 3,
    });
    const mine = await prompt(g.layla, { page: 'candidates', jobId: g.f1 });
    expect(mine).toContain('Scoring guide v1 for Falcon engineer');
    // Tarek, Sami and Huda, as keys; each one's cited CV line.
    expect([...new Set(mine.match(/\bC\d+\b/g))].toSorted()).toEqual(['C1', 'C2', 'C3']);
    expect(mine.split(FALCON_CLAIM)).toHaveLength(4);
    expect(mine).not.toMatch(HIDDEN);
    expect(mine).not.toContain(DUNE_CLAIM);
  });

  // SAFETY: mutation check: dropped the `!ctx.reach ||` filter from `itemsOf` (assistant composition) -> this test
  // failed (Tarek's Dune Logistics line was a source in Layla's prompt)
  it('Scenario: One candidate, one record. His page on her job holds nothing of the Dune Logistics job', async () => {
    const context = { page: 'candidate', candidateId: g.tarek, jobId: g.f1 };
    expect(await line(g.layla, context)).toMatchObject({ title: 'Tarek Mansour', subtitle: 'Falcon engineer' });
    const mine = await prompt(g.layla, context);
    expect(mine).toContain(FALCON_CLAIM);
    expect(mine).not.toContain(DUNE_CLAIM);
    expect(mine).not.toMatch(HIDDEN);
    // No group, no change: Rana reads the person's whole record, as before.
    expect(await prompt(g.rana, context)).toContain(DUNE_CLAIM);
  });

  it('a person she names gets a key only if she can list them', async () => {
    const everyone = 'Compare Tarek Mansour, Sami Haddad, Huda Karim, Mariam Saleh and Noor Aziz';
    const named = async (userId: string) => {
      // The answer repeats every key it could have been given; a key that stands for someone comes back as their name.
      reply = answer({
        statements: [
          { text: 'C1, C2, C3, C4 and C5.', citations: [{ sourceId: 'S1', quote: 'Falcon engineer: stage' }] },
        ],
      });
      const result = await ask(userId, { page: 'desk' }, everyone);
      return result.status === 'answered' ? (result.statements[0]?.text ?? '') : result.status;
    };
    const hers = await named(g.layla);
    for (const name of ['Tarek Mansour', 'Sami Haddad', 'Huda Karim']) expect(hers).toContain(name);
    expect(hers).not.toMatch(HIDDEN);
    expect(hers).toContain('C4 and C5.');
    const all = await named(g.rana);
    for (const name of ['Tarek Mansour', 'Sami Haddad', 'Huda Karim', 'Mariam Saleh', 'Noor Aziz'])
      expect(all).toContain(name);
  });

  // SAFETY: mutation check: `memberReach` returning null for a recruiter in a group -> this test failed (the context
  // line of the Dune Logistics job was returned in place of 403)
  it('Scenario: The assistant cannot act on hidden work. A Dune Logistics id is refused as an unknown one is', async () => {
    const unknown = crypto.randomUUID();
    const contexts = [
      { page: 'candidates', jobId: g.d1 },
      { page: 'rubric', jobId: g.d1 },
      { page: 'candidate', candidateId: g.mariam },
      { page: 'candidate', candidateId: g.mariam, jobId: g.d1 },
      // Someone she cannot list on her own job's page, and someone she can on a job she cannot see.
      { page: 'candidate', candidateId: g.mariam, jobId: g.f1 },
      { page: 'candidate', candidateId: g.tarek, jobId: g.d1 },
      { page: 'interview', interviewId: g.mariamInterview },
      { page: 'candidates', jobId: unknown },
      { page: 'candidate', candidateId: unknown },
      { page: 'interview', interviewId: unknown },
    ];
    const before = await g.rows();
    sent.length = 0;
    // The model would propose a change, were it asked.
    reply = answer({ action: { type: 'move_stage', candidates: ['C1'] } });
    for (const context of contexts) {
      await expect(line(g.layla, context), JSON.stringify(context)).rejects.toThrow(ForbiddenError);
      await expect(ask(g.layla, context, 'Move this candidate to Round 2')).rejects.toThrow(ForbiddenError);
    }
    // Nothing reached the model, and no turn, proposal or change was stored.
    expect(sent).toEqual([]);
    expect(await g.rows()).toEqual(before);
    // No group, no change.
    expect(await line(g.rana, { page: 'candidates', jobId: g.d1 })).toMatchObject({ title: 'Dune dispatcher' });
    expect(await line(g.rana, { page: 'candidate', candidateId: g.mariam })).toMatchObject({ title: 'Mariam Saleh' });
  });

  // The re-read in `confirmAction` has its own mutation check in modules/assistant (assistant.test.ts); here the real
  // modules behind it refuse her.
  // SAFETY: mutation check: `memberReach` returning null for a recruiter in a group -> this test failed (the first
  // confirm was applied while the job was marked "Not on it")
  it('Scenario: An old confirmation. A proposal made before the job left her reach is refused, and nothing changes', async () => {
    reply = answer({ action: { type: 'draft_evidence_request', candidates: ['C1'] } });
    const asked = await ask(
      g.layla,
      { page: 'candidate', candidateId: g.tarek, jobId: g.f1 },
      'Draft an evidence request for Tarek Mansour',
    );
    const preview = asked.status === 'answered' ? asked.previews[0] : undefined;
    expect(preview).toMatchObject({ type: 'draft_evidence_request', candidateName: 'Tarek Mansour' });
    const confirm = () => g.as(g.layla, (ctx) => assistant.confirmAction(ctx, preview?.proposalId ?? ''));
    const requests = async () =>
      (await g.admin.execute(sql`select 1 from evidence.request where candidate_id = ${g.tarek} and job_id = ${g.f1}`))
        .length;

    await g.hideFromLayla(g.f1, true);
    const before = await g.rows();
    try {
      // Tarek is now on no job she sees: not found, as an unknown proposal is.
      await expect(confirm()).rejects.toThrow('This preview is not available.');
      expect(await g.rows()).toEqual(before);
    } finally {
      await g.hideFromLayla(g.f1, false);
    }
    // The refusal used nothing up: back in her reach, the same preview applies, once.
    expect(await requests()).toBe(0);
    expect(await confirm()).toEqual({ status: 'applied' });
    expect(await requests()).toBe(1);
    const [entry] = await g.admin.execute<{ actor: string; job: string }>(
      sql`select actor_id as actor, after ->> 'jobId' as job from audit.entry where action = 'assistant.confirmed'`,
    );
    expect(entry).toEqual({ actor: g.layla, job: g.f1 });
  });

  // ADR-006 point 7: everything sent to the model is redacted with the whole workspace's names, for everyone. She lists
  // fewer people than the workspace holds, so the names are read as the workspace, only to redact.
  // SAFETY: mutation check: `redactionNames` wired without `asWholeWorkspace` (apps/web/src/server/assistant.ts), so
  // the names are read under her own scope -> this test failed ("Mariam Saleh" reached the model in the CV line)
  // SAFETY: mutation check: `out.others` taken from her own list again in `gather` -> this test failed the same way
  it("a hidden person's name never reaches the model: not inside evidence on her job, and not when she types it", async () => {
    await g.claim(g.f1, g.tarek, 'migrated the ledger with Mariam Saleh over two quarters');
    const page = { page: 'candidate', candidateId: g.tarek, jobId: g.f1 };
    const inEvidence = await prompt(g.layla, page);
    expect(inEvidence).toContain('migrated the ledger with [PERSON] over two quarters');
    expect(inEvidence).not.toMatch(/Mariam|Saleh/);
    // No group, no change: Rana lists Mariam, so the line is redacted for her as it always was.
    expect(await prompt(g.rana, page)).toContain('migrated the ledger with [PERSON] over two quarters');

    // Typed: a hidden person's full name against a name nobody in the workspace has.
    const said = { statements: [{ text: 'C1 has a CV claim.', citations: [{ sourceId: 'S3', quote: 'settlement' }] }] };
    const turn = async (name: string) => {
      sent.length = 0;
      reply = answer(said);
      const result = await ask(g.layla, page, `Did Tarek Mansour work with ${name}?`);
      const [stored] = await g.admin.execute<{ question: string; answer: unknown }>(
        sql`select question, answer from assistant.turn where user_id = ${g.layla} order by created_at desc, id desc limit 1`,
      );
      return { result, stored, prompt: sent[0] ?? '' };
    };
    const hidden = await turn('Mariam Saleh');
    const stranger = await turn('Zed Quill');
    expect(hidden.prompt).toContain('Question: Did C1 work with [PERSON]?');
    expect(hidden.prompt).not.toMatch(/Mariam|Saleh/);
    expect(stranger.prompt).toContain('Question: Did C1 work with Zed Quill?');
    // Beyond the redacted span, the two are the same: the sources, the answer she is shown and the stored turn.
    expect(rest(hidden.prompt)).toBe(rest(stranger.prompt));
    expect(hidden.result).toEqual(stranger.result);
    expect(hidden.result).toMatchObject({
      status: 'answered',
      statements: [{ text: 'Tarek Mansour has a CV claim.' }],
    });
    expect(hidden.stored?.answer).toEqual(stranger.stored?.answer);
    // The turn keeps her own words, as typed, in both cases.
    expect([hidden.stored?.question, stranger.stored?.question]).toEqual([
      'Did Tarek Mansour work with Mariam Saleh?',
      'Did Tarek Mansour work with Zed Quill?',
    ]);
  });

  // SAFETY: mutation check: dropped the lookJobIds line from the assistant's `scorecards` read -> this test failed
  // (her question on the job she looks at was refused with 403)
  it('a job she only looks at: she asks and reads, and no change is previewed', async () => {
    await g.as(g.omar, (ctx) => g.workspaces.setJobChoice(ctx, { userId: g.layla, jobId: g.d1, choice: 'look' }));
    try {
      const context = { page: 'candidates', jobId: g.d1 };
      expect(await line(g.layla, context)).toMatchObject({ title: 'Dune dispatcher', count: 3 });
      expect(await prompt(g.layla, context)).toContain(DUNE_CLAIM);
      const proposals = async () =>
        (await g.admin.execute(sql`select 1 from assistant.proposal where user_id = ${g.layla} and used_at is null`))
          .length;
      const waiting = await proposals();
      reply = answer({ action: { type: 'draft_evidence_request', candidates: ['C1'] } });
      const asked = await ask(g.layla, { page: 'candidate', candidateId: g.mariam, jobId: g.d1 }, 'Draft a request');
      expect(asked).toEqual({ status: 'unanswered' });
      expect(await proposals()).toBe(waiting);
    } finally {
      await g.as(g.omar, (ctx) => g.workspaces.setJobChoice(ctx, { userId: g.layla, jobId: g.d1, choice: null }));
    }
    await expect(line(g.layla, { page: 'candidates', jobId: g.d1 })).rejects.toThrow(ForbiddenError);
  });
});
