import { describe, expect, it } from 'vitest';
import { SchemaMismatch } from '../citations.ts';
import { createAiClient, memoryTokenBudget, BudgetExceeded } from '../client.ts';
import { fakeProvider } from '../providers.ts';
import type { AiService } from '../service.ts';
import { codeLines, readCodeRequest } from './evidence.readCode.ts';

// Feature: AI reading of the candidate's code against the anchored levels (AIV-P1-194). Synthetic data only.

const file = (path: string, lines: number) => ({
  path,
  text: Array.from({ length: lines }, (_, i) => `// line ${i + 1}`).join('\n') + '\n',
});
const input = {
  competency: { name: 'Test automation design', anchors: { 1: ['sleeps'], 3: ['waits'], 5: ['failures'] } },
  files: [file('tests/checkout.spec.ts', 120)],
  languages: ['TypeScript'],
  readme: 'A shop.',
};
const finding = (over: object = {}) => ({
  anchorLevel: 3,
  observation: 'Waits on a condition.',
  sourceId: 'S2',
  startLine: 1,
  endLine: 3,
  ...over,
});
const answer = (over: object = {}) => ({
  level: 3,
  reason: null,
  purpose: 'production',
  language: 'TypeScript',
  findings: [finding(), finding()],
  limit: 'One file read.',
  ...over,
});

const rules = (value: unknown) => {
  const parsed = readCodeRequest(input).schema.safeParse(value);
  return parsed.success ? [] : parsed.error.issues.map((i) => ('params' in i ? i.params?.['reason'] : i.code));
};

describe('the code citation check (AIV-P1-194)', () => {
  it('accepts lines inside a file that was sent', () => {
    expect(rules(answer())).toEqual([]);
    expect(rules(answer({ findings: [finding({ startLine: 101, endLine: 120 }), finding()] }))).toEqual([]);
  });

  // SAFETY: mutation check: the range test removed from codeCitationProblem -> "lines 400 to 420", "one line past the
  // end", "a range that ends before it starts" and "asks once more" failed.
  it.each([
    ['a file that was not sent', finding({ sourceId: 'src/app.ts' }), 'citation_file'],
    ['the README, which is not code', finding({ sourceId: 'S1' }), 'citation_file'],
    ['lines 400 to 420 of a 120 line file', finding({ startLine: 400, endLine: 420 }), 'citation_range'],
    ['one line past the end', finding({ endLine: 121 }), 'citation_range'],
    ['a range that ends before it starts', finding({ startLine: 9, endLine: 4 }), 'citation_range'],
    ['more lines than a person may be shown', finding({ startLine: 1, endLine: 21 }), 'citation_too_long'],
  ])('rejects %s', (_, bad, reason) => {
    expect(rules(answer({ findings: [finding(), bad] }))).toContain(reason);
  });

  it('rejects a level outside 1 to 5, and a null level with no reason or with findings', () => {
    expect(rules(answer({ level: 7 }))).not.toEqual([]);
    expect(rules(answer({ level: null, findings: [] }))).toContain('no_level_shape');
    expect(rules(answer({ level: null, reason: 'not_enough_code' }))).toContain('no_level_shape');
    expect(rules(answer({ level: null, reason: 'not_enough_code', findings: [] }))).toEqual([]);
    expect(rules(answer({ findings: [finding()] }))).toContain('level_shape');
  });

  it('numbers the lines as a finding counts them', () => {
    const [, source] = readCodeRequest(input).sources;
    expect(source?.text).toContain('File: tests/checkout.spec.ts\n1| // line 1\n');
    expect(codeLines(input.files[0]?.text ?? '')).toHaveLength(120);
  });
});

const call = (outputs: unknown[], budget = memoryTokenBudget()) => {
  let n = 0;
  const service: AiService = async () => ({
    output: JSON.stringify(outputs[Math.min(n++, outputs.length - 1)]),
    usage: { inputTokens: 100, outputTokens: 10 },
  });
  const ai = createAiClient({ provider: fakeProvider(), budget, service, sleep: async () => {} });
  const result = ai.generateStructured({
    ...readCodeRequest(input),
    workspaceId: '0190d4a2-0000-7000-8000-000000000194',
    identifiers: { names: ['Hessa Al Mazrouei'], emails: ['hessa@example.com'], phones: [] },
  });
  return { result, calls: () => n };
};

describe('the call (AIV-P1-194)', () => {
  const bad = answer({ findings: [finding(), finding({ startLine: 400, endLine: 420 })] });

  it('asks once more after a citation the files do not hold, then rejects', async () => {
    const { result, calls } = call([bad, bad]);
    await expect(result).rejects.toBeInstanceOf(SchemaMismatch);
    expect(calls()).toBe(2);
    await expect(call([bad, answer()]).result).resolves.toMatchObject({ level: 3 });
  });

  it('sends nothing when the workspace budget is spent', async () => {
    const { result, calls } = call([answer()], memoryTokenBudget(0));
    await expect(result).rejects.toBeInstanceOf(BudgetExceeded);
    expect(calls()).toBe(0);
  });
});
