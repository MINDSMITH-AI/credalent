// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useHashTarget } from './useHashTarget.ts';

afterEach(() => {
  cleanup();
  window.location.hash = '';
  document.body.innerHTML = '';
});

// AIV-P1-105, AIV-P1-257: the element the address's #fragment names is scrolled to and focused.
it('returns the fragment and moves focus to the element it names', () => {
  document.body.innerHTML = '<div id="evidence-i1" tabindex="-1"></div>';
  const target = document.getElementById('evidence-i1') as HTMLElement;
  target.scrollIntoView = vi.fn();
  window.location.hash = '#evidence-i1';
  const { result } = renderHook(() => useHashTarget());
  act(() => undefined);
  expect(result.current).toBe('evidence-i1');
  expect(target.scrollIntoView).toHaveBeenCalled();
  expect(document.activeElement).toBe(target);
});
