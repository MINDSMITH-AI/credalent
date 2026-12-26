// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useReportedError } from './useReportedError.ts';

// The route list is fetched when a page crashes. A crash is often a file that would not load, so this one may not either.
vi.mock('../domain/routeTemplate.ts', () => ({
  routeTemplate: () => {
    throw new Error('Loading chunk failed');
  },
}));
const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(null));
vi.stubGlobal('fetch', send);
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

// SAFETY: mutation check: reported the raw pathname when the list would not load -> this test failed (the token was sent)
it('still reports the crash when the route list does not load, without the address', async () => {
  window.history.replaceState(null, '', '/r/Xk9_Tok3n');
  renderHook(() => useReportedError(Object.assign(new Error('x'), { digest: 'a1b2c3' }), 'portal'));
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[1].body).toBe(JSON.stringify({ digest: 'a1b2c3', surface: 'portal', route: '/[id]' }));
});
