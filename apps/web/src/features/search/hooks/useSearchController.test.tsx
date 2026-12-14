/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSearchController } from './useSearchController.ts';

// AIV-P1-494: "/", Cmd+K and Ctrl+K open search, except while a person types in a field.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const press = (init: KeyboardEventInit, target: Element = document.body) =>
  act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
const services = { searchWorkspace: vi.fn(), searchEvidence: vi.fn() };

describe('Scenario Outline: Keyboard shortcuts open search', () => {
  it.each([{ key: '/' }, { key: 'k', metaKey: true }, { key: 'K', ctrlKey: true }])('%j opens it', (init) => {
    const { result } = renderHook(() => useSearchController(services));
    press(init);
    expect(result.current.open).toBe(true);
  });

  it.each([{ key: 'k' }, { key: '/', ctrlKey: true }, { key: 'k', metaKey: true, altKey: true }])(
    '%j does not',
    (init) => {
      const { result } = renderHook(() => useSearchController(services));
      press(init);
      expect(result.current.open).toBe(false);
    },
  );

  it.each([{ key: '/' }, { key: 'k', metaKey: true }])('%j in a text field does not', (init) => {
    const input = document.body.appendChild(document.createElement('input'));
    const { result } = renderHook(() => useSearchController(services));
    press(init, input);
    input.remove();
    expect(result.current.open).toBe(false);
  });
});
