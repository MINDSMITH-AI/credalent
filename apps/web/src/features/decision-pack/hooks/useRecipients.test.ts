/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { recipientSchema } from '../domain/pack.ts';
import { useRecipients } from './useRecipients.ts';

// AIV-P1-482 "The send-shortlist form clears its errors too": a refused send shows each row's errors, and each clears
// once its field is fixed, without sending again. Synthetic recipients only.
describe('useRecipients', () => {
  // SAFETY: mutation check: errors re-checked blank rows, not the typed ones -> this test failed (both errors stayed)
  it('Scenario: errors show after a refused send and disappear as the fields are fixed', () => {
    const { result } = renderHook(() => useRecipients(null, recipientSchema));
    expect(result.current.errors).toEqual([]);
    act(() => {
      expect(result.current.valid()).toBeNull();
    });
    expect(result.current.errors).toEqual([{ name: true, email: 'invalid' }]);
    act(() => result.current.onRecipientChange(0, 'name', 'QA Client Two'));
    expect(result.current.errors).toEqual([{ email: 'invalid' }]);
    act(() => result.current.onRecipientChange(0, 'email', 'qa-client2@example.com'));
    expect(result.current.errors).toEqual([{}]);
    let people: unknown;
    act(() => {
      people = result.current.valid();
    });
    expect(people).toEqual([{ name: 'QA Client Two', email: 'qa-client2@example.com' }]);
  });
});
