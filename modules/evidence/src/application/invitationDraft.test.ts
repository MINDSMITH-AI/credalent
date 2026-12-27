import { AiUnavailable, BudgetExceeded, recordFallback, SchemaMismatch } from '@credalent/ai';
import type { InWorkspace, WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { GRADE_LIMIT } from '../domain/mapping.ts';
import type { EvidenceItemView } from './evidence.ts';
import { invitationDraftUseCases, type InvitationSource } from './invitationDraft.ts';

vi.mock('@credalent/ai', async (original) => ({
  ...(await original<typeof import('@credalent/ai')>()),
  recordFallback: vi.fn(async () => {}),
}));

// AIV-P2-157: what an invitation is drafted from. Redaction, roles and the read are proven against PostgreSQL in
// tests/integration/src/invitation-draft.test.ts. Synthetic cast only.
const ctx = { workspaceId: 'w1', userId: 'u1', tx: {} } as unknown as WorkspaceContext;
const target = { candidateId: 'hala', jobId: 'job' };
const item = (id: string, over: Record<string, unknown> = {}, source: Record<string, unknown> = {}) =>
  ({
    id,
    excerpt: `Work ${id}`,
    excerptSpan: null,
    provenance: 'submitted',
    strength: 'medium',
    limit: 'Never sent.',
    competencies: [{ jobId: 'job', competencyId: 'c', level: 2 }],
    ...over,
    source: { id: `s-${id}`, kind: 'document', label: 'Plan typed by a recruiter', url: null, ...source },
  }) as unknown as EvidenceItemView;

const run = async (
  items: EvidenceItemView[],
  ask?: (sources: InvitationSource[]) => Promise<{ phrase: string; itemIds: string[] }[]>,
  step: InWorkspace = (work) => work(ctx),
) =>
  invitationDraftUseCases({
    storeFor: () => ({ list: async () => items }) as never,
    authorize: async () => undefined,
    candidateJob: async () => null,
    ...(ask && { draftWorks: async () => ask }),
  }).draftInvitation(step, target);

describe('draftInvitation (AIV-P2-157)', () => {
  it('Scenario: A cited draft: sends the work that fits best and returns each phrase with its evidence', async () => {
    const ask = vi.fn(async () => [{ phrase: 'the test harness', itemIds: ['harness'] }]);
    const harness = item('harness', { competencies: [{ jobId: 'job', competencyId: 'c', level: 4 }] });
    const repo = item('repo', {}, { kind: 'repository', label: 'release-checks' });
    expect(await run([repo, harness], ask)).toEqual({
      works: [{ phrase: 'the test harness', items: [harness] }],
      failed: false,
    });
    // Only a repository's own name goes with its excerpt: never a typed label, a limit or a level.
    expect(ask).toHaveBeenCalledExactlyOnceWith([
      { itemId: 'harness', kind: 'document', text: 'Work harness' },
      { itemId: 'repo', kind: 'repo', text: 'repository release-checks\nWork repo' },
    ]);
  });

  // SAFETY: mutation check: removed the isCandidatesWord line from workToName -> the claim row failed
  // SAFETY: mutation check: removed the WORK_KINDS line -> the interview note, reference call and test result rows failed
  it.each([
    ['a CV line', item('x', {}, { kind: 'cv' })],
    ['a claim', item('x', { provenance: 'claim', strength: 'claim' })],
    ['an interview note', item('x', {}, { kind: 'interview_note' })],
    ['a reference call', item('x', {}, { kind: 'reference_call' })],
    ['a test result', item('x', {}, { kind: 'assessment' })],
    ['a reviewed work sample', item('x', {}, { kind: 'portal_submission', label: 'Work sample, reviewed' })],
    ["the model's own code reading", item('x', { excerptSpan: 'AI reading of code' }, { kind: 'repository' })],
    [
      "an earlier skill scan's grade",
      item(
        'x',
        { excerpt: 'Skill signal Python: STRONG (code_files)', limit: GRADE_LIMIT },
        { kind: 'repository', label: 'suite' },
      ),
    ],
    ['a merged pull request', item('x', {}, { kind: 'repository', checkMethod: 'Merged pull request' })],
    ['an open contradiction', item('x', { openContradiction: true })],
    ['work that shows nothing for this job', item('x', { competencies: [] })],
  ])('never names %s: the fixed message stands and the model is not called', async (_, left) => {
    const ask = vi.fn();
    expect(await run([left], ask)).toEqual({ works: [], failed: false });
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    new SchemaMismatch('evidence.draftInvitation', ['works.0.phrase:not_in_source']),
    new AiUnavailable('evidence.draftInvitation', 'down'),
    new BudgetExceeded('evidence.draftInvitation', 'w1'),
  ])('Scenario: a rejected answer, no AI or a used-up budget ($name) is a failed draft, counted', async (error) => {
    expect(await run([item('a')], async () => Promise.reject(error))).toEqual({ works: [], failed: true });
    expect(recordFallback).toHaveBeenLastCalledWith('evidence.draftInvitation', 'w1', 'job');
  });

  it('an app with no AI has failed to draft', async () => {
    expect(await run([item('a')])).toEqual({ works: [], failed: true });
  });

  it('asks the model with no transaction open', async () => {
    const events: string[] = [];
    const step: InWorkspace = async (work) => {
      events.push('open');
      const value = await work(ctx);
      events.push('close');
      return value;
    };
    await run([item('a')], async () => (events.push('ask'), []), step);
    expect(events).toEqual(['open', 'close', 'ask']);
  });
});
