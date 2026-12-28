import { describe, expect, it } from 'vitest';
import { MASTER_DATA_REQUESTS, mayAgree, requestSummary } from './secondPerson.ts';

// AIV-P2-200: what the preview of a waiting request says, from what the request stores. Synthetic values.
const WORKSPACE = '0190d4a2-0000-7000-8000-0000000000b1';

const state = (input: object) =>
  requestSummary({ kind: 'entryState', input: { to: 'archived', reason: 'No longer used', ...input } });

const problemPreview = (problem: { title: string; fixed: boolean } | null) => ({
  changes: null,
  refused: false,
  message: { scope: 'problem', problem } as never,
});

describe('requestSummary', () => {
  // A kit's competency is stored by its kit and position: archiving it must not read as archiving the kit.
  it('a state change of a kit competency or regional hint is an entry in that kit, not the kit', () => {
    expect(state({ entry: 'competency', packKey: 'payments_fintech', position: 2 })).toMatchObject({
      subject: 'payments_fintech',
      inKit: true,
    });
    expect(state({ entry: 'regionalHint', packKey: 'payments_fintech', region: 'ksa' }).inKit).toBe(true);
    expect(state({ entry: 'pack', packKey: 'payments_fintech' }).inKit).toBeUndefined();
  });

  it('a suspension names the change, the workspace to look up and the reason', () => {
    expect(
      requestSummary({
        kind: 'status',
        input: { workspaceId: WORKSPACE, change: 'suspend', reason: 'Unpaid invoice for 60 days' },
      }),
    ).toEqual({ what: 'suspend', subject: null, reason: 'Unpaid invoice for 60 days', workspaceId: WORKSPACE });
    expect(
      requestSummary({ kind: 'status', input: { change: 'suspend', reason: 'x', reasonForMembers: true } }),
    ).toMatchObject({ membersSeeReason: true });
  });

  it.each([
    ['skill', { name: 'Prompt evaluation', key: 'prompt_evaluation' }, 'Prompt evaluation'],
    ['pack', { label: 'Fintech', key: 'fintech' }, 'Fintech'],
    ['roleFamily', { jobTypeKey: 'sales', family: 'applied_ai' }, 'sales'],
    [
      'skillAlias',
      { skillKey: 'prompt_design', proposalId: 'p1', reason: 'The same skill by another name' },
      'prompt_design',
    ],
    [
      'entryState',
      { entry: 'skill', skill: 'prompt_design', to: 'archived', reason: 'No longer used' },
      'prompt_design',
    ],
    ['import', { version: 4, reason: 'Quarterly skills refresh', file: {} }, null],
  ] as const)('a master data %s save names its entry', (kind, input, subject) => {
    expect(requestSummary({ kind, input }).subject).toBe(subject);
    expect(requestSummary({ kind, input }).what).toBe(kind);
  });

  it('a change with two names carries the second: the state an entry moves to, the family a job type moves to', () => {
    expect(requestSummary({ kind: 'entryState', input: { skill: 'prompt_design', to: 'archived' } }).to).toBe(
      'archived',
    );
    expect(requestSummary({ kind: 'roleFamily', input: { jobTypeKey: 'sales', family: 'applied_ai' } }).to).toBe(
      'applied_ai',
    );
    expect(requestSummary({ kind: 'skill', input: { name: 'Prompt evaluation' } })).not.toHaveProperty('to');
  });

  // SAFETY: mutation check: `mayAgree` returned true while the preview was loading -> this test failed
  it('Agree waits for what a master data save would change; a suspension has no such wait', () => {
    const change = { group: 'skills', kind: 'added', id: 's', name: 'S', fields: [] } as never;
    expect(mayAgree({ what: 'skill' }, 'loading')).toBe(false);
    expect(mayAgree({ what: 'import' }, 'failed')).toBe(false);
    expect(mayAgree({ what: 'skill' }, { changes: null, refused: true })).toBe(false);
    expect(mayAgree({ what: 'skill' }, { changes: [change], refused: false })).toBe(true);
    expect(mayAgree({ what: 'suspend' }, 'loading')).toBe(true);
  });

  // AIV-P2-226: a message to more than 500 people.
  it('a message is named by its title: a new one, or a planned one changed', () => {
    const message = { title: 'Planned maintenance on Friday', body: 'Synthetic.', kind: 'good_to_know' };
    expect(requestSummary({ kind: 'message', input: { id: null, message } })).toEqual({
      what: 'message',
      subject: 'Planned maintenance on Friday',
      reason: null,
    });
    expect(requestSummary({ kind: 'message', input: { id: 'b1', message } }).what).toBe('messageChange');
    expect(requestSummary({ kind: 'message', input: {} })).toEqual({ what: 'message', subject: null, reason: null });
  });

  // SAFETY: mutation check: `mayAgree` answered true for a message whatever the preview -> this test failed
  it('Agree waits until the whole message and who it is for are shown', () => {
    const message = { title: 'T', count: 620 } as never;
    for (const what of ['message', 'messageChange'] as const) {
      expect(mayAgree({ what }, 'loading')).toBe(false);
      expect(mayAgree({ what }, 'failed')).toBe(false);
      expect(mayAgree({ what }, { changes: null, refused: true })).toBe(false);
      expect(mayAgree({ what }, { changes: null, refused: false })).toBe(false);
      expect(mayAgree({ what }, { changes: null, refused: true, message })).toBe(false);
      expect(mayAgree({ what }, { changes: null, refused: false, message })).toBe(true);
    }
  });

  // SAFETY: mutation check: `audienceUnnamed` always answered false -> this test failed
  it('Agree stays off for a message to the workspaces of a problem that no longer exists; a fixed one is still named', () => {
    expect(mayAgree({ what: 'message' }, problemPreview(null))).toBe(false);
    expect(mayAgree({ what: 'message' }, problemPreview({ title: 'CV uploads fail', fixed: true }))).toBe(true);
    expect(mayAgree({ what: 'message' }, problemPreview({ title: 'CV uploads fail', fixed: false }))).toBe(true);
    // Another scope names no problem and needs none.
    expect(
      mayAgree({ what: 'message' }, { ...problemPreview(null), message: { scope: 'all', problem: null } as never }),
    ).toBe(true);
  });

  it('a request it cannot read is "unknown" with nothing named', () => {
    expect(requestSummary(null)).toEqual({ what: 'unknown', subject: null, reason: null });
    expect(requestSummary({ kind: 'status', input: { change: 'delete' } }).what).toBe('unknown');
  });

  // AIV-P2-202, AIV-P2-203: only a change that makes or removes an Owner waits for a second person.
  it('a team change names who is invited, or the person by their team row for the caller to name', () => {
    expect(
      requestSummary({
        kind: 'teamInvite',
        input: { emails: ['sami@example.com', 'zain@example.com'], role: 'owner', lastDay: null },
      }),
    ).toEqual({ what: 'teamInvite', subject: 'sami@example.com, zain@example.com', reason: null });
    expect(requestSummary({ kind: 'teamRole', input: { operatorId: 'op-1', role: 'owner' } })).toEqual({
      what: 'teamRole',
      subject: null,
      reason: null,
      to: 'owner',
      operatorId: 'op-1',
    });
    expect(requestSummary({ kind: 'teamRemove', input: { operatorId: 'op-1', toUserId: null } })).toEqual({
      what: 'teamRemove',
      subject: null,
      reason: null,
      operatorId: 'op-1',
    });
  });

  // AIV-P2-205: a company's places and its owner.
  it('more places and a change of owner name the workspace to look up, the places asked for and the reason', () => {
    const reason = 'Two recruiters join in January';
    expect(
      requestSummary({ kind: 'places', input: { workspaceId: WORKSPACE, members: 12, requestKey: 'k', reason } }),
    ).toEqual({ what: 'places', subject: null, reason, to: '12', workspaceId: WORKSPACE });
    // The chosen person's id is not shown: the preview names them.
    expect(requestSummary({ kind: 'companyOwner', input: { workspaceId: WORKSPACE, toUserId: 'u1', reason } })).toEqual(
      { what: 'companyOwner', subject: null, reason, workspaceId: WORKSPACE },
    );
  });

  // SAFETY: mutation check: made `mayAgree` skip the COMPANY_REQUESTS branch -> this test failed (Agree could be
  // pressed for a change of owner while its preview was still loading)
  it('Agree waits until the second person can read what more places or a change of owner would do', () => {
    const places = { used: 4, from: 10, to: 12, basedOn: 0, amounts: null };
    const owner = { current: null, next: 'Yara Rahman', waitDays: 3 };
    const read = { changes: null, refused: false };
    for (const what of ['places', 'companyOwner'] as const) {
      expect(mayAgree({ what }, 'loading')).toBe(false);
      expect(mayAgree({ what }, 'failed')).toBe(false);
      expect(mayAgree({ what }, read)).toBe(false);
      expect(mayAgree({ what }, { ...read, refused: true, places, owner })).toBe(false);
    }
    expect(mayAgree({ what: 'places' }, { ...read, places })).toBe(true);
    expect(mayAgree({ what: 'companyOwner' }, { ...read, owner })).toBe(true);
    expect(MASTER_DATA_REQUESTS).not.toContain('places');
    expect(MASTER_DATA_REQUESTS).not.toContain('companyOwner');
    expect(MASTER_DATA_REQUESTS[0]).toBe('pack');
  });

  it('a team change is not master data: Agree needs no preview of changes', () => {
    expect(MASTER_DATA_REQUESTS).not.toContain('teamInvite');
    expect(MASTER_DATA_REQUESTS).toContain('pack');
    expect(MASTER_DATA_REQUESTS).not.toContain('reject');
    expect(mayAgree({ what: 'teamRemove' }, { changes: null, refused: false })).toBe(true);
  });
});
