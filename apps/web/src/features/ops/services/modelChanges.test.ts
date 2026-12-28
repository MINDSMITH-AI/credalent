import { revalidatePath } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addModelChangeEntry, correctModelChangeEntry } from './modelChanges.ts';

// AIV-P5-073: a saved change is read again by the open page, so the new words show; a refused one changes nothing.
const add = vi.fn<() => Promise<object>>();
const correct = vi.fn<() => Promise<object>>();
vi.mock('@/server/operator', () => ({
  platformOperator: async () => ({ userId: 'u1' }),
  previewModelChange: vi.fn(),
  addModelChange: () => add(),
  correctModelChange: () => correct(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

const entry = { version: '2026.11', releasedOn: '2026-11-04', sentence: 'New words.', templateVersions: [] };
const correction = { id: '0190d4a2-0000-7000-8000-00000000a001', sentence: 'New words.', reason: 'Plainer words here' };

describe('the model change actions', () => {
  // SAFETY: mutation check: removed revalidatePath from correctModelChangeEntry -> the correction's case failed
  it.each([
    ['an added change', add, () => addModelChangeEntry(entry)],
    ['a correction', correct, () => correctModelChangeEntry(correction)],
  ] as const)('%s revalidates the page it shows on, a refused one does not', async (_name, write, send) => {
    write.mockResolvedValue({ refused: 'email' });
    await send();
    expect(revalidatePath).not.toHaveBeenCalled();
    write.mockResolvedValue({});
    await send();
    expect(revalidatePath).toHaveBeenCalledExactlyOnceWith('/ops/quality');
  });
});
