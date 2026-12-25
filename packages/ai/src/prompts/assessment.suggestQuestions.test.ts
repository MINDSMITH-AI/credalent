import { describe, expect, it } from 'vitest';
import { codeExcerptProblem, sourceLabel } from '../citations.ts';
import { createAiClient, memoryTokenBudget } from '../client.ts';
import { fakeProvider } from '../providers.ts';
import { codeExcerptSource, suggestQuestionsRequest, suggestQuestionsSchema } from './assessment.suggestQuestions.ts';

// AIV-P1-191: a question may cite the lines of the candidate's own code. Synthetic repository and code.
const spec = codeExcerptSource({
  id: 'code:c1:0:0',
  path: 'tests/checkout.spec.ts',
  commitSha: 'a1b2c3d4e5f6',
  startLine: 41,
  text: "test('pays by card', async ({ page }) => {\n  await page.goto('/checkout');\n  await page.waitForTimeout(3000);\n});",
});
const schema = suggestQuestionsSchema([{ id: 'C1', citable: ['S1'], code: new Map([['S2', spec.range]]) }]);
const cited = { sourceId: 'S2', path: 'tests/checkout.spec.ts', startLine: 41, endLine: 44 };
const answer = (code: object[], citations: object[] = []) => {
  const question = {
    text: 'Why a 3-second fixed sleep in the checkout spec, and what would you wait on instead?',
    strongAnswer: 'Names what the page shows once it is ready.',
    weakAnswer: 'Cannot say what the sleep waits for.',
    citations,
    code,
  };
  return { gaps: [{ competencyId: 'C1', questions: [question, question] }] };
};
const rulesOf = (output: unknown) =>
  schema.safeParse(output).error?.issues.map((i) => (i.code === 'custom' ? i.message : i.code)) ?? [];

describe('a code excerpt as a source', () => {
  it('carries its path, commit and the line numbers it holds', () => {
    expect(spec.range).toEqual({ id: 'code:c1:0:0', path: 'tests/checkout.spec.ts', startLine: 41, endLine: 44 });
    expect(spec.source.text).toContain('File: tests/checkout.spec.ts at commit a1b2c3d\n41| test(');
    expect(spec.source.text).toContain('\n43|   await page.waitForTimeout(3000);');
  });
});

describe('the code citation check', () => {
  it('takes a question citing the lines it was given, with no quote', () => {
    expect(schema.safeParse(answer([cited])).success).toBe(true);
    expect(codeExcerptProblem(spec.range, { ...cited, startLine: 43, endLine: 43 })).toBeNull();
  });

  // SAFETY: mutation check: the `endLine <= lines` bound removed from codeCitationProblem -> this test failed
  // SAFETY: mutation check: the path check removed from codeExcerptProblem -> the tests/login.spec.ts row failed
  it.each([
    [{ ...cited, path: 'tests/login.spec.ts' }, 'citation_file'],
    [{ ...cited, sourceId: 'S9' }, 'citation_file'],
    [{ ...cited, startLine: 300, endLine: 310 }, 'citation_range'],
    [{ ...cited, startLine: 40, endLine: 42 }, 'citation_range'],
    [{ ...cited, startLine: 43, endLine: 45 }, 'citation_range'],
    [{ ...cited, startLine: 44, endLine: 42 }, 'citation_range'],
    [{ ...cited, startLine: 0, endLine: 42 }, 'too_small'],
  ])('refuses %o as %s', (citation, rule) => {
    expect(rulesOf(answer([citation]))).toContain(rule);
  });

  // SAFETY: mutation check: the schema looked the excerpt up in every gap, not its own -> this test failed
  it("refuses another gap's excerpt: a question cites its own gap's code only", () => {
    const two = suggestQuestionsSchema([
      { id: 'C1', citable: ['S1'] },
      { id: 'C2', citable: ['S3'], code: new Map([['S2', spec.range]]) },
    ]);
    const output = {
      gaps: [answer([cited]).gaps[0], { ...answer([cited]).gaps[0], competencyId: 'C2' }],
    };
    const issues = two.safeParse(output).error?.issues.map((i) => [i.path[1], i.message]);
    expect(issues).toEqual([
      [0, 'citation_file'],
      [0, 'citation_file'],
    ]);
  });

  it('refuses a question citing nothing, and code on a gap that has none', () => {
    expect(rulesOf(answer([]))).toContain('too_small');
    const bare = suggestQuestionsSchema([{ id: 'C1', citable: ['S1'] }]);
    expect(bare.safeParse(answer([cited])).success).toBe(false);
  });

  it('is asked once more after a citation of unread lines, then fails with nothing kept', async () => {
    let calls = 0;
    const provider = fakeProvider({ completion: JSON.stringify(answer([{ ...cited, endLine: 310 }])) });
    const ai = createAiClient({
      provider,
      budget: memoryTokenBudget(),
      onUsage: () => calls++,
    });
    const request = suggestQuestionsRequest(
      { title: 'QA Automation Engineer', domainPack: null },
      [
        {
          id: 'C1',
          name: 'Test automation design',
          levelNeeded: 4,
          provenLevel: 0,
          claimedLevel: 3,
          sources: [{ id: 'e1', evidence: 'medium, submitted' }],
          code: { anchors: { 1: ['a'], 3: ['b'], 5: ['c'] }, excerpts: [spec.range] },
        },
      ],
      [{ id: 'e1', kind: 'repo', text: 'Level 3 of 5' }, spec.source],
    );
    expect(sourceLabel(1)).toBe('S2');
    expect(request.prompt).toContain('Code: S2 (lines 41-44). In code, level 1: a | level 3: b | level 5: c.');
    await expect(
      ai.generateStructured({ ...request, workspaceId: 'w1', identifiers: { names: [], emails: [], phones: [] } }),
    ).rejects.toMatchObject({
      name: 'SchemaMismatch',
      rules: expect.arrayContaining([expect.stringContaining('citation_range')]),
    });
    expect(calls).toBe(2);
  });
});
