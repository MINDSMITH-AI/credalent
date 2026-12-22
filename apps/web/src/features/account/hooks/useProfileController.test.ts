// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useProfileController } from './useProfileController.ts';

vi.mock('../services/saveDisplayName.ts', () => ({ saveDisplayName: vi.fn() }));

describe('useProfileController', () => {
  it('says an empty name is required as soon as the field is left', () => {
    const { result } = renderHook(() => useProfileController('Ayesha'));
    act(() => result.current.onBlur());
    expect(result.current.invalid).toBe(false);
    act(() => result.current.onChange('  '));
    act(() => result.current.onBlur());
    expect(result.current.invalid).toBe(true);
  });
});
