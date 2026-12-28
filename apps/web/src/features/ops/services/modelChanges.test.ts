import { revalidatePath } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addModelChangeEntry, correctModelChangeEntry, previewModelChangeEntry } from './modelChanges.ts';

// AIV-P5-073: a saved change is read again by the open page, so the new words show; a refused one changes nothing.
const add = vi.fn<(...args: unknown[]) => Promise<object>>();
const correct = vi.fn<(...args: unknown[]) => Promise<object>>();
const preview = vi.fn<(...args: unknown[]) => Promise<object>>();
vi.mock('@/server/operator', () => ({
  platformOperator: async () => ({ userId: 'u1' }),
  previewModelChange: (...args: unknown[]) => preview(...args),
  addModelChange: (...args: unknown[]) => add(...args),
  correctModelChange: (...args: unknown[]) => correct(...args),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

const entry = { version: '2026.11', releasedOn: '2026-11-04', sentence: 'New words.', templateVersions: [] };
const correction = { id: '0190d4a2-0000-7000-8000-00000000a001', sentence: 'New words.', reason: 'Plainer words here' };

describe('the model change actions', () => {
  // SAFETY: mutation check: made previewModelChangeEntry call addModelChange -> this test failed
  it('a preview answers the change and writes nothing', async () => {
    preview.mockResolvedValue({ change: entry });
    await expect(previewModelChangeEntry(entry)).resolves.toEqual({ change: entry });
    expect(preview).toHaveBeenCalledWith(entry);
    expect(add).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  const { id, ...words } = correction;
  // SAFETY: mutation check: removed revalidatePath from correctModelChangeEntry -> the correction's case failed
  it.each([
    ['an added change', add, () => addModelChangeEntry(entry), [entry]],
    ['a correction', correct, () => correctModelChangeEntry(correction), [id, words]],
  ] as const)('%s is written and re-reads its page, a refused one does not', async (_name, write, send, args) => {
    write.mockResolvedValue({ refused: 'email' });
    await send();
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledWith(...args);
    write.mockResolvedValue({});
    await send();
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith('/ops/quality');
  });
});
