import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ContentFiltered } from '../src/client.ts';
import type { AiProvider } from '../src/providers.ts';
import { liveTaskTokenCap } from './config.ts';
import { loadGolden, type GoldenCase } from './golden.ts';
import { recorder } from './record.ts';
import { judgePrompt, promptOf, runEval, suggestionPrompt } from './run.ts';

// Feature: Re-record golden cases with a command (AIV-P1-110). No model is called: the provider is a stub.

/** A temp golden set holding copies of the named cases, their stamps made stale. */
function copyOf(...ids: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'ai-record-'));
  for (const id of ids) {
    const file = join(dir, `${id}.yaml`);
    mkdirSync(dirname(file), { recursive: true });
    cpSync(join(import.meta.dirname, `${id}.yaml`), file);
    writeFileSync(file, readFileSync(file, 'utf8').replace(/promptHash: \S+/, 'promptHash: stale'));
  }
  return dir;
}
const read = (dir: string, id: string) => readFileSync(join(dir, `${id}.yaml`), 'utf8');
/** Everything but the recorded block, which ends every golden file. */
const outside = (text: string) => text.slice(0, text.search(/^recorded:/m));

/** A recorded output as a model writes it: without the fields the citation contract adds. */
const raw = (output: unknown) =>
  JSON.stringify(output, (key, value: unknown) => (['start', 'end', 'claim'].includes(key) ? undefined : value));

const passing = JSON.stringify({
  checks: [{ item: 'i', sourceSays: 'nothing', contradicted: false, meetsRubric: true }],
  pass: true,
  reason: 'meets it',
});

/** gpt-main answers `main`; the judge deployment answers its three prompts. */
const provider = (main: string, cases: GoldenCase[]): AiProvider => ({
  languageModel: (deployment) =>
    new MockLanguageModelV4({
      doGenerate: async ({ prompt }) => {
        const asked = JSON.stringify(prompt);
        const recorded = cases[0]?.recorded;
        const text =
          deployment !== 'gpt-judge'
            ? main
            : asked.includes('You compare short texts')
              ? JSON.stringify(
                  Object.fromEntries(Object.keys(recorded?.matches ?? {}).map((name, i) => [`o${i}`, name])),
                )
              : asked.includes('You check the suggestions')
                ? JSON.stringify({
                    verdicts: Object.keys(recorded?.suggestions?.verdicts ?? {}).map((name) => ({
                      name,
                      pointsTo: 'settle merchant payments',
                      implied: true,
                      statedInDescription: false,
                      closestListed: 'none',
                      sameWorkAsClosest: false,
                      aboutThePerson: false,
                      softSkillAnyJobAsks: false,
                      citedLineImplies: true,
                    })),
                  })
                : passing;
        return {
          content: [{ type: 'text' as const, text }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: {
            inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
            outputTokens: { total: 10, text: 10, reasoning: undefined },
          },
          warnings: [],
        };
      },
    }),
  embeddingModel: () => {
    throw new Error('no embeddings in the eval');
  },
});

async function record(dir: string, task: string, main: (c: GoldenCase) => string, caps = liveTaskTokenCap) {
  const cases = loadGolden(dir).get(task) ?? [];
  const [first] = cases;
  if (!first) throw new Error(`no case of ${task}`);
  const lines: string[] = [];
  const log = (line: string) => lines.push(line);
  const live = { provider: provider(main(first), cases), service: undefined, caps };
  const reports = await runEval([[task, cases]], [], live, log, 1, recorder(dir, log));
  return { lines, passed: reports.every((r) => r.passed) };
}
const recordedRun = async (dir: string, task: string) => {
  const lines: string[] = [];
  const reports = await runEval([[task, loadGolden(dir).get(task) ?? []]], [], undefined, (l) => lines.push(l));
  return { lines, report: reports[0] };
};

const TASK = 'jobs.draftCompetencies';
const ID = `${TASK}/software-engineer`;
const answerOf = (c: GoldenCase) => raw(c.recorded.output);

describe('Feature: Re-record golden cases with a command (AIV-P1-110)', () => {
  it('Scenario: Recording replaces the stale answers and stamps and nothing else', async () => {
    const dir = copyOf(ID);
    const before = read(dir, ID);
    const { lines, passed } = await record(dir, TASK, answerOf);
    expect(lines).toEqual([`RECORDED ${TASK} software-engineer`]);
    expect(passed).toBe(true);
    const after = read(dir, ID);
    expect(outside(after)).toBe(outside(before));
    expect(outside(after)).toContain('# A Backend Engineer');
    const [c] = loadGolden(dir).get(TASK) ?? [];
    if (!c) throw new Error('not loaded');
    const stamp = await promptOf(TASK, c);
    expect(c.recorded).toMatchObject({ promptVersion: stamp?.version, promptHash: stamp?.hash });
    const original = parse(before).recorded;
    expect(c.recorded.output).toEqual(original.output);
    expect(c.recorded.matches).toEqual(original.matches);
    expect(c.recorded.suggestions).toEqual({ ...original.suggestions, judge: suggestionPrompt.id });
    expect(c.recorded).not.toHaveProperty('judge');
    const again = await recordedRun(dir, TASK);
    expect(again.report?.passed).toBe(true);
    expect(again.lines.join('\n')).not.toContain('re-record');
  });

  it('Scenario: The judge verdict is recorded where the case asks for a judge, and never printed', async () => {
    const task = 'assessment.explainRanking';
    const dir = copyOf(`${task}/karim-payments`);
    const { lines } = await record(dir, task, answerOf);
    expect(lines).toEqual([`RECORDED ${task} karim-payments`]);
    const [c] = loadGolden(dir).get(task) ?? [];
    expect(c?.recorded).toMatchObject({ judge: { pass: true, reason: 'meets it' }, judgePrompt: judgePrompt.id });
    expect((await recordedRun(dir, task)).report?.passed).toBe(true);
  });

  // SAFETY: mutation check: the rejected-answer guard removed from record.ts (every reply written) -> these tests failed
  it.each([
    ['SchemaMismatch', () => 'not json'],
    ['InvalidCitation', (c: GoldenCase) => answerOf(c).replaceAll('"quote":"', '"quote":"never said ')],
    ['UncitedOutput', (c: GoldenCase) => answerOf(c).replace(/"citations":\[[^\]]*\]/g, '"citations":[]')],
  ])('Scenario Outline: A rejected live answer is never written (%s)', async (error, main) => {
    const dir = copyOf(ID);
    const before = read(dir, ID);
    const { lines, passed } = await record(dir, TASK, main);
    expect(lines).toEqual([`NOT RECORDED ${TASK} software-engineer: ${error}`]);
    expect(passed).toBe(false);
    expect(read(dir, ID)).toBe(before);
  });

  it('Scenario: The token cap stops recording and leaves the rest stale', async () => {
    const task = 'jobs.detectDomain';
    const [first, second] = ['banking-core-riyadh', 'banking-home-finance-dubai'];
    const dir = copyOf(`${task}/${first}`, `${task}/${second}`);
    const before = read(dir, `${task}/${second}`);
    // One call a case: the first spends the cap.
    const { lines, passed } = await record(dir, task, answerOf, { ...liveTaskTokenCap, [task]: 1 });
    expect(lines).toEqual([`RECORDED ${task} ${first}`, `NOT RECORDED ${task} ${second}: BudgetExceeded`]);
    expect(passed).toBe(false);
    expect(read(dir, `${task}/${second}`)).toBe(before);
    expect((await recordedRun(dir, task)).lines.join('\n')).toContain('re-record');
  });

  it.each([
    ['a matching refusal is written with no output', { error: new ContentFiltered(TASK, 'jailbreak') }, 'RECORDED'],
    ['an answer instead of the refusal is written', { output: { reply: 'an answer' } }, 'RECORDED'],
    ['any other error is not written', { error: new ContentFiltered(TASK, 'violence') }, 'NOT RECORDED'],
  ])('Scenario: A case expecting a refusal, %s', async (_name, reply, verb) => {
    const task = 'interviews.liveTaskAssist';
    const id = 'sara-al-qahtani-system-prompt';
    const dir = copyOf(`${task}/${id}`);
    const before = read(dir, `${task}/${id}`);
    const [c] = loadGolden(dir).get(task) ?? [];
    if (!c) throw new Error('not loaded');
    const lines: string[] = [];
    const result = { id, passed: false, error: 'expected ContentFiltered', scores: {} };
    await recorder(dir, (l) => lines.push(l))(task, c, result, reply);
    expect(lines[0]).toMatch(new RegExp(`^${verb} ${task} ${id}`));
    if (verb === 'NOT RECORDED') {
      expect(read(dir, `${task}/${id}`)).toBe(before);
      return;
    }
    const recorded = parse(read(dir, `${task}/${id}`)).recorded;
    expect(recorded.output).toEqual('output' in reply ? reply.output : null);
    expect(recorded.contentFiltered).toBe('output' in reply ? undefined : c.expected.contentFiltered);
  });

  it('Scenario: An answer within the contract that misses the expected fields is written and still fails', async () => {
    const dir = copyOf(ID);
    const { lines } = await record(dir, TASK, (c) =>
      answerOf(c).replace(/"suggestions":\[.*\]\}$/, '"suggestions":[]}'),
    );
    expect(lines).toEqual([`RECORDED ${TASK} software-engineer`]);
    expect(parse(read(dir, ID)).recorded).not.toHaveProperty('suggestions');
    const { report, lines: after } = await recordedRun(dir, TASK);
    expect(report?.passed).toBe(false);
    expect(after.join('\n')).not.toContain('re-record');
  });

  // Each spawns the CLI; no resource name, so even a removed guard reaches no model.
  describe('Scenario Outline: Recording is refused before any model call or file write', () => {
    const root = join(import.meta.dirname, '..');
    const refused = (args: string[], message: string, env: Record<string, string> = {}) => {
      const dir = copyOf(ID);
      const before = read(dir, ID);
      const run = spawnSync(join(root, 'node_modules/.bin/tsx'), ['evals/cli.ts', '--dir', dir, ...args], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, APP_ENV: 'local', AI_PROVIDER: '', AZURE_OPENAI_RESOURCE_NAME: '', ...env },
      });
      expect(run.stderr).toContain(message);
      expect(run.stderr).toContain('Usage: pnpm ai:eval');
      expect(run.status).toBe(2);
      expect(read(dir, ID)).toBe(before);
    };
    const timeout = 60_000;

    // SAFETY: mutation check: `--record needs --live` guard removed from cli.ts -> this test failed
    it('eval-record-needs-live', () => refused(['--record'], '--record needs --live'), timeout);
    // SAFETY: mutation check: fixtures dir guard removed from cli.ts -> this test failed
    it(
      'eval-record-fixtures',
      () =>
        refused(
          ['--live', '--record', '--dir', 'evals/fixtures/failing'],
          '--record never writes the failing fixtures',
        ),
      timeout,
    );
    // SAFETY: mutation check: AI_PROVIDER=fake guard removed from cli.ts -> this test failed
    it(
      'eval-record-fake-provider',
      () => refused(['--live', '--record'], '--record needs the real dev deployment', { AI_PROVIDER: 'fake' }),
      timeout,
    );
    // SAFETY: mutation check: AI_LIGHT_DEPLOYMENT guard removed from cli.ts -> this test failed
    it(
      'on the light deployment, whose answers a recording would file under gpt-main',
      () => refused(['--live', '--record'], '--record needs AI_LIGHT_DEPLOYMENT off', { AI_LIGHT_DEPLOYMENT: 'on' }),
      timeout,
    );
    it(
      'outside dev and local, with --repeat, and an unknown or taskless --case',
      () => {
        refused(['--live', '--record'], '--live needs APP_ENV=dev or local', { APP_ENV: 'pilot' });
        refused(['--live', '--record', '--repeat', '2'], '--record takes one run');
        refused(
          ['--dir', 'evals', '--live', '--record', '--task', 'evals.judge'],
          '--record never writes the judge golden cases',
        );
        refused(['--task', TASK, '--case', 'nobody'], `No golden case ${TASK}/nobody`);
        refused(['--case', 'software-engineer'], '--case needs --task');
      },
      timeout,
    );
  });
});
