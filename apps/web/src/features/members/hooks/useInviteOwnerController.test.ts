/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useInviteOwnerController } from './useInviteOwnerController.ts';

// AIV-P5-070: an invite or a new link refused at the members limit says so. Synthetic cast only.
const JOB = '0190d4a2-0000-7000-8000-000000002071';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const refused = { ok: false, error: 'quota_reached', feature: 'core.members' } as const;
const services = { inviteToJob: vi.fn(async () => refused), copyInviteLinkAgain: vi.fn(async () => refused) };
const render = () => renderHook(() => useInviteOwnerController(JOB, 'hiring_owner', services)).result;

it('R24: the reason starts empty (AIV-P1-801)', () => {
  expect(render().current.reason).toBe('');
});

describe('useInviteOwnerController at the members limit', () => {
  it('a refused invite marks the card, and opening it again clears the mark', async () => {
    const result = render();
    await act(async () => {
      await expect(result.current.onConfirm()).rejects.toThrow();
    });
    expect(result.current.atLimit).toBe(true);
    act(() => result.current.onOpenChange(true));
    expect(result.current.atLimit).toBe(false);
  });

  it('a refused "Copy the link again" shows the limit and no link', async () => {
    const result = render();
    await act(() => result.current.onCopyAgain(JOB));
    expect([result.current.copyFailed, result.current.atLimit, result.current.link]).toEqual([true, true, null]);
  });
});
