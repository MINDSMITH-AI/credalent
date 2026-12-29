import { describe, expect, it } from 'vitest';
import { decisionErrors, decisionRequest, findingKey } from './moderation.ts';

// AIV-P5-026 (#530). Synthetic opaque ids.
const item = {
  workspaceId: '0190d4a2-0000-7000-8000-0000000005a1',
  jobId: '0190d4a2-0000-7000-8000-0000000005b1',
  workspaceName: 'Sample Logistics LLC',
  title: 'Warehouse Supervisor',
  flags: [{ rule: 'photo' as const }],
};

describe('decisionRequest', () => {
  it('sends the ids and the flags shown, never the title, and a message and reason only where the decision carries them', () => {
    const ids = { workspaceId: item.workspaceId, jobId: item.jobId, shown: item.flags };
    expect(decisionRequest(item, 'no_problem', 'ignored', 'ignored')).toEqual({ ...ids, decision: 'no_problem' });
    for (const decision of ['fix_asked', 'removed'] as const)
      expect(decisionRequest(item, decision, 'Please fix it.', 'A photo.')).toEqual({
        ...ids,
        decision,
        message: 'Please fix it.',
        reason: 'A photo.',
      });
  });
});

describe('decisionErrors', () => {
  it('needs a decision, and a message and reason for "Ask for a fix" and "Remove" only', () => {
    expect(decisionErrors(null, '', '')).toEqual({ decision: true, message: false, reason: false });
    expect(decisionErrors('no_problem', '', '')).toEqual({ decision: false, message: false, reason: false });
    expect(decisionErrors('fix_asked', ' ', 'x')).toEqual({ decision: false, message: true, reason: false });
    expect(decisionErrors('removed', 'x', '')).toEqual({ decision: false, message: false, reason: true });
  });
});

describe('findingKey', () => {
  it('words the photo and age rules together or apart', () => {
    expect(findingKey([{ rule: 'photo' }, { rule: 'age', limit: 30 }])).toBe('photoAge');
    expect(findingKey([{ rule: 'age', limit: 30 }])).toBe('age');
    expect(findingKey([{ rule: 'pay' }])).toBeNull();
  });
});
