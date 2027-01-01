/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { SendPage } from '../domain/send.ts';
import { useSendShortlistController } from './useSendShortlistController.ts';

// AIV-P5-043: "Issue a new link" refused by the plan says so in its card. Synthetic opaque ids.
const ID = '0190d4a2-0000-7000-8000-000000002072';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const page = { jobId: ID, rows: [], answerBy: [], outbound: false, recipient: null, sent: { packId: ID } };

describe('useSendShortlistController: a new link', () => {
  it.each([
    [{ error: 'feature_not_in_plan', feature: 'packs.client' } as const, true],
    [null, false],
  ])('refused with %o, the card says the plan: %s', async (answer, locked) => {
    const unused = vi.fn();
    const hook = renderHook(() =>
      useSendShortlistController(page as unknown as SendPage, {
        reissueClientLink: async () => answer,
        sendShortlist: unused,
        previewShortlist: unused,
        undoSend: unused,
        previewShortlistEmail: unused,
        revokeClientLink: unused,
      }),
    );
    await act(async () => {
      await expect(hook.result.current.onReissue(ID, 'Huda Al Mansoori')).rejects.toThrow('reissue refused');
    });
    expect(hook.result.current.reissueLocked).toBe(locked);
  });
});
