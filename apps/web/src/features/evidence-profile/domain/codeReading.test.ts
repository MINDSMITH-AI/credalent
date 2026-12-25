import type { CodeReadingView } from '@credalent/evidence';
import { describe, expect, it } from 'vitest';
import { codeReadingViews } from './codeReading.ts';

// Feature: The code reading on the candidate evidence profile (AIV-P1-195). Synthetic data only.

const guides = new Map([
  ['c1', { levels: null, indicators: [], negativeIndicators: [], anchors: { 1: ['a1'], 3: ['a3', 'b3'], 5: ['a5'] } }],
]);
const reading: CodeReadingView = {
  competencyId: 'c1',
  sourceId: 's1',
  repository: 'checkout-e2e',
  url: 'https://github.com/hessa-demo/checkout-e2e',
  status: 'read',
  commitSha: 'a1b2c3d4e5f6',
  level: 4,
  purpose: 'production',
  language: 'TypeScript',
  findings: [
    {
      anchorLevel: 3,
      observation: 'Waits on a condition.',
      path: 'tests/e2e #1/checkout.spec.ts',
      startLine: 41,
      endLine: 44,
      excerpt: 'await expect(total).toHaveText("49")',
    },
  ],
  limit: 'One file read.',
  filesRead: 4,
  filesEligible: 9,
  promptVersion: 'evidence.readCode@1',
  model: 'gpt-4.1-mini',
  itemId: 'i1',
};

describe('codeReadingViews', () => {
  it('gives the anchor the level reaches, the short commit and a link to the cited lines', () => {
    const [view] = codeReadingViews([reading], guides, [])['c1'] ?? [];
    expect(view).toMatchObject({
      state: 'read',
      level: 4,
      anchor: { level: 3, text: 'a3; b3' },
      commit: 'a1b2c3d',
      standing: null,
    });
    expect(view?.state === 'read' && view.findings[0]).toMatchObject({
      file: 'checkout.spec.ts',
      href: 'https://github.com/hessa-demo/checkout-e2e/blob/a1b2c3d4e5f6/tests/e2e%20%231/checkout.spec.ts#L41-L44',
    });
  });

  it.each([
    [{ status: 'pending' }, 'reading'],
    [{ status: 'failed' }, 'failed'],
    [{ status: 'budget' }, 'budget'],
    [{ status: 'not_enough_code', level: null, filesEligible: 0 }, 'no_files'],
    [{ status: 'not_enough_code', level: null }, 'too_little'],
  ] as const)('reads %j as %s', (change, state) => {
    expect(codeReadingViews([{ ...reading, ...change }], guides, [])['c1']?.[0]?.state).toBe(state);
  });
});
