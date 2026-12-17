// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialValues, type DefinitionIdentity, type PlatformValues } from '../domain/definitionForm.ts';
import { useDefinitionFormController } from './useDefinitionFormController.ts';

const { push, save } = vi.hoisted(() => ({ push: vi.fn(), save: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('../services/saveLibrary.ts', () => ({ saveDefinition: save }));

// AIV-P1-559: the definition form's save: what it sends, what it keeps on a refusal, and where it goes on a save.
const platform: PlatformValues = {
  description: 'Writing a retry.',
  levels: ['One', 'Two', 'Three', 'Four', 'Five'],
  indicators: [],
  negativeIndicators: ['A retried charge is applied twice'],
  aliases: [],
};
const identity: DefinitionIdentity = { kind: 'competency', mode: 'overrides', packKey: 'payments_fintech' };
const open = () =>
  renderHook(() =>
    useDefinitionFormController({
      identity,
      initial: initialValues(identity, 'Idempotent payment APIs', 'idempotent', null, platform, null),
      platform,
      backHref: '/app/settings/library',
    }),
  );

beforeEach(() => vi.clearAllMocks());

describe('Scenario: An override cannot weaken a safety rule', () => {
  it('sends the shorter list, keeps what was typed when the server refuses, and does not leave', async () => {
    save.mockResolvedValue({ ok: false, error: 'negative_indicators' });
    const { result } = open();
    act(() => result.current.onChange({ negativeIndicators: [] }));
    expect(result.current.dirty).toBe(true);
    await act(() => result.current.onSubmit());
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ negativeIndicators: [] }));
    expect(result.current.refusal).toBe('negative_indicators');
    expect(result.current.values.negativeIndicators).toEqual([]);
    expect(push).not.toHaveBeenCalled();
  });

  it('a save leaves for the library, with no unsaved changes left', async () => {
    save.mockResolvedValue({ ok: true, id: 'd1' });
    const { result } = open();
    act(() => result.current.onChange({ description: 'Our meaning.' }));
    await act(() => result.current.onSubmit());
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Our meaning.', negativeIndicators: null }),
    );
    expect(push).toHaveBeenCalledWith('/app/settings/library');
    expect(result.current.dirty).toBe(false);
  });

  it('a lost connection says so and keeps the values', async () => {
    save.mockRejectedValue(new Error('offline'));
    const { result } = open();
    act(() => result.current.onChange({ description: 'Our meaning.' }));
    await act(() => result.current.onSubmit());
    expect(result.current.refusal).toBe('failed');
    expect(result.current.values.description).toBe('Our meaning.');
  });
});
