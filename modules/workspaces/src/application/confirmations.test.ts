import { describe, expect, it, vi } from 'vitest';
import { CONFIRMATION_TTL_MS, confirmationsUseCases, hashInput } from './confirmations.ts';
import type { WorkspaceStore } from './workspaces.ts';

// AIV-P1-230: the preview's record and the confirm's match. Single use, the user binding and RLS run on PostgreSQL in
// tests/integration/src/mcp-create-job.test.ts.

const NOW = new Date('2026-12-04T09:00:00Z');
const ctx = { userId: 'u1', workspaceId: 'w1', role: 'recruiter' as const, status: 'active' as const, tx: {} };

function setUp() {
  const store = {
    insertConfirmation: vi.fn(),
    useConfirmation: vi.fn(async () => true),
    findConfirmation: vi.fn<WorkspaceStore['findConfirmation']>(),
  };
  const cases = confirmationsUseCases({
    storeFor: () => store as unknown as WorkspaceStore,
    newId: () => 'c1',
    now: () => NOW,
  });
  return { store, cases };
}

describe('hashInput', () => {
  it('hashes the same values the same in any key order, and a changed value differently', () => {
    const input = { title: 'Platform Engineer', jobTypeId: 'software_engineering', description: 'Synthetic.' };
    const reordered = { description: 'Synthetic.', title: 'Platform Engineer', jobTypeId: 'software_engineering' };
    expect(hashInput(reordered)).toBe(hashInput(input));
    expect(hashInput({ ...input, title: 'Platform Engineer II' })).not.toBe(hashInput(input));
    expect(hashInput(input)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('confirmations', () => {
  it('records the member, tool, input hash and an expiry 10 minutes on the injected clock', async () => {
    const { store, cases } = setUp();
    await expect(cases.prepareConfirmation(ctx, 'create_job_draft', { title: 'x' })).resolves.toBe('c1');
    expect(store.insertConfirmation).toHaveBeenCalledWith('w1', {
      id: 'c1',
      userId: 'u1',
      tool: 'create_job_draft',
      inputHash: hashInput({ title: 'x' }),
      // Stored only for a tool a person confirms (AIV-P1-548).
      input: null,
      expiresAt: new Date(NOW.getTime() + CONFIRMATION_TTL_MS),
    });
    expect(CONFIRMATION_TTL_MS).toBe(600_000);
  });

  it('reads a person-confirmed preview: open until used or 10 minutes old, and what it matches', async () => {
    const { store, cases } = setUp();
    const row = {
      tool: 'request_evidence',
      inputHash: hashInput({ jobId: 'j1', message: 'm' }),
      input: { client: 'Claude', fields: { jobId: 'j1' } },
      expiresAt: new Date(NOW.getTime() + 1),
      usedAt: null,
    };
    store.findConfirmation.mockResolvedValue(row);
    const read = await cases.readConfirmation(ctx, 'c1');
    expect(store.findConfirmation).toHaveBeenCalledWith('w1', 'c1', 'u1');
    expect(read).toMatchObject({ tool: 'request_evidence', client: 'Claude', fields: { jobId: 'j1' }, open: true });
    expect(read?.matches({ jobId: 'j1', message: 'm' })).toBe(true);
    expect(read?.matches({ jobId: 'j1', message: 'edited' })).toBe(false);
    for (const closed of [{ usedAt: NOW }, { expiresAt: NOW }]) {
      store.findConfirmation.mockResolvedValue({ ...row, ...closed });
      expect((await cases.readConfirmation(ctx, 'c1'))?.open).toBe(false);
    }
    // Nobody's, or one the model confirms, which stores no input.
    for (const none of [null, { ...row, input: null }]) {
      store.findConfirmation.mockResolvedValue(none);
      expect(await cases.readConfirmation(ctx, 'c1')).toBeNull();
    }
  });

  it("matches on the context's member, the tool, the input's hash and the clock's now", async () => {
    const { store, cases } = setUp();
    await expect(cases.useConfirmation(ctx, 'c1', 'create_job_draft', { title: 'x' })).resolves.toBe(true);
    expect(store.useConfirmation).toHaveBeenCalledWith('w1', {
      id: 'c1',
      userId: 'u1',
      tool: 'create_job_draft',
      inputHash: hashInput({ title: 'x' }),
      at: NOW,
    });
  });
});
