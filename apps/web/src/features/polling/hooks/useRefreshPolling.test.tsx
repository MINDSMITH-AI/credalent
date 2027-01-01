/** @vitest-environment jsdom */
import { act, cleanup, render, screen } from '@testing-library/react';
import { Suspense, use, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useRefreshPolling } from './useRefreshPolling.ts';

const router = { refresh: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const first = Promise.resolve('Unnamed applicant');
/** A page whose refresh shows nothing new until the server's answer is there, as Next's router does. */
function Page({ answers }: { answers: Promise<string>[] }) {
  const [shown, setShown] = useState(first);
  router.refresh.mockImplementation(() => setShown(answers.shift() ?? first));
  useRefreshPolling(true, 5000);
  return <p>{use(shown)}</p>;
}

it('never replaces a refresh that takes longer than the interval, and shows its answer', async () => {
  vi.useFakeTimers();
  const slow = Promise.withResolvers<string>();
  const next = Promise.withResolvers<string>();
  await act(async () =>
    render(
      <Suspense>
        <Page answers={[slow.promise, next.promise]} />
      </Suspense>,
    ),
  );
  await act(async () => vi.advanceTimersByTime(5000));
  await act(async () => vi.advanceTimersByTime(15_000));
  expect(router.refresh).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Unnamed applicant')).toBeTruthy();
  await act(async () => slow.resolve('Daniel Novak'));
  expect(screen.getByText('Daniel Novak')).toBeTruthy();
  // And goes on with the next.
  await act(async () => vi.advanceTimersByTime(5000));
  expect(router.refresh).toHaveBeenCalledTimes(2);
});
