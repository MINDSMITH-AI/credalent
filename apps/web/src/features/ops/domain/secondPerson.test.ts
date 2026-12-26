import { describe, expect, it } from 'vitest';
import { requestSummary } from './secondPerson.ts';

// AIV-P2-200: what the preview of a waiting request says, from what the request stores. Synthetic values.
const WORKSPACE = '0190d4a2-0000-7000-8000-0000000000b1';

describe('requestSummary', () => {
  it('a suspension names the change, the workspace to look up and the reason', () => {
    expect(
      requestSummary({
        kind: 'status',
        input: { workspaceId: WORKSPACE, change: 'suspend', reason: 'Unpaid invoice for 60 days' },
      }),
    ).toEqual({ what: 'suspend', subject: null, reason: 'Unpaid invoice for 60 days', workspaceId: WORKSPACE });
  });

  it.each([
    ['skill', { name: 'Prompt evaluation', key: 'prompt_evaluation' }, 'Prompt evaluation'],
    ['pack', { label: 'Fintech', key: 'fintech' }, 'Fintech'],
    ['roleFamily', { jobTypeKey: 'sales', family: 'applied_ai' }, 'applied_ai'],
    ['import', { version: 4, reason: 'Quarterly skills refresh', file: {} }, null],
  ] as const)('a master data %s save names its entry', (kind, input, subject) => {
    expect(requestSummary({ kind, input }).subject).toBe(subject);
    expect(requestSummary({ kind, input }).what).toBe(kind);
  });

  it('a request it cannot read is "unknown" with nothing named', () => {
    expect(requestSummary(null)).toEqual({ what: 'unknown', subject: null, reason: null });
    expect(requestSummary({ kind: 'status', input: { change: 'delete' } }).what).toBe('unknown');
  });
});
