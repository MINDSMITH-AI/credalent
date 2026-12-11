import { FeatureError } from '@credalent/billing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddFeatureRequest } from '../domain/featureMaster.ts';
import { addFeature, editFeature } from './featureMaster.ts';

// AIV-P5-039: the feature master's server actions, called directly. Synthetic opaque ids.
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const operator = vi.fn<() => Promise<{ userId: string }>>();
const addFeatureToMaster = vi.fn(async (..._args: unknown[]) => {});
const editFeatureInMaster = vi.fn(async (..._args: unknown[]) => {});

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  addFeatureToMaster: (...args: unknown[]) => addFeatureToMaster(...args),
  editFeatureInMaster: (...args: unknown[]) => editFeatureInMaster(...args),
}));

const fields: Omit<AddFeatureRequest, 'key' | 'reason'> = {
  label: ' Interview transcripts ',
  group: 'interviews',
  type: 'on_off',
  routes: [' /interviews/:id '],
};

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: THEO });
});

describe('addFeature (server action)', () => {
  it('adds the feature with trimmed fields and the trimmed reason', async () => {
    expect(await addFeature({ ...fields, key: 'interviews.transcripts', reason: ' New paid feature ' })).toEqual({
      ok: true,
    });
    expect(addFeatureToMaster).toHaveBeenCalledWith(
      {
        key: 'interviews.transcripts',
        label: 'Interview transcripts',
        group: 'interviews',
        type: 'on_off',
        routes: ['/interviews/:id'],
      },
      'New paid feature',
    );
  });

  it('answers a refusal from the master as its code, not a thrown message', async () => {
    addFeatureToMaster.mockRejectedValueOnce(new FeatureError('key_taken'));
    expect(await addFeature({ ...fields, key: 'core.members', reason: 'New paid feature' })).toEqual({
      ok: false,
      error: 'key_taken',
    });
  });

  it('rethrows anything else', async () => {
    addFeatureToMaster.mockRejectedValueOnce(new Error('db down'));
    await expect(addFeature({ ...fields, key: 'a.b', reason: 'New paid feature' })).rejects.toThrow('db down');
  });

  // SAFETY: mutation check: removed `await platformOperator()` from addFeature -> this test failed (the master was called)
  it('a non-operator gets 403 and nothing is added', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(addFeature({ ...fields, key: 'a.b', reason: 'New paid feature' })).rejects.toThrow('403');
    expect(addFeatureToMaster).not.toHaveBeenCalled();
  });
});

describe('editFeature (server action)', () => {
  it('edits by key and never sends a new one', async () => {
    await editFeature({ ...fields, key: 'core.jobs', reason: 'One name per thing' });
    expect(editFeatureInMaster).toHaveBeenCalledWith(
      'core.jobs',
      { label: 'Interview transcripts', group: 'interviews', type: 'on_off', routes: ['/interviews/:id'] },
      'One name per thing',
    );
  });

  it('a request that sends a different key is refused and nothing changes', async () => {
    await expect(
      editFeature({ ...fields, key: 'core.jobs', newKey: 'core.live_jobs', reason: 'One name per thing' } as never),
    ).rejects.toThrow();
    expect(editFeatureInMaster).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from editFeature -> this test failed (the master was called)
  it('a non-operator gets 403 and nothing changes', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(editFeature({ ...fields, key: 'core.jobs', reason: 'One name per thing' })).rejects.toThrow('403');
    expect(editFeatureInMaster).not.toHaveBeenCalled();
  });
});
