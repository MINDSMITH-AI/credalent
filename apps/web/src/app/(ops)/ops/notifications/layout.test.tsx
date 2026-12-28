// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NotificationsLayout from './layout.tsx';

// AIV-P2-226: /ops/notifications says when a message waits for a second person.
const server = vi.hoisted(() => ({
  platformOperator: vi.fn(async (_action: string) => ({})),
  waitingRequests: vi.fn(async (): Promise<{ what: string }[] | null> => []),
}));
vi.mock('@/server/operator', () => server);
afterEach(cleanup);

describe('the notifications section', () => {
  it('Scenario: Ask, then agree: says that a message waits and that nothing is sent until a second person agrees', async () => {
    server.waitingRequests.mockResolvedValue([{ what: 'message' }, { what: 'suspend' }]);
    render(await NotificationsLayout({ children: <p>The page</p> }));
    expect(screen.getByRole('status').textContent).toBe(
      '1 message waits for a second person. Nothing is sent until they agree. See what is waiting',
    );
    expect(screen.getByRole('link', { name: 'See what is waiting' }).getAttribute('href')).toBe('/ops');
    expect(server.platformOperator).toHaveBeenCalledWith('news.write');
  });

  it('says nothing while none waits, or when the requests could not be read, and still shows the page', async () => {
    for (const waiting of [[], [{ what: 'messageChange' }, { what: 'message' }], null]) {
      server.waitingRequests.mockResolvedValue(waiting);
      render(await NotificationsLayout({ children: <p>The page</p> }));
      expect(screen.getByRole('status').textContent).toBe(
        waiting?.length
          ? '2 messages wait for a second person. Nothing is sent until they agree. See what is waiting'
          : '',
      );
      expect(screen.getByText('The page')).toBeTruthy();
      cleanup();
    }
  });
});
