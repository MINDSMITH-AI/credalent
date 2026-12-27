import { describe, expect, it } from 'vitest';
import { consoleUseCases, type ConsolePorts } from './console.ts';

// AIV-P2-203: what a leaving operator holds is read one request at a time. Synthetic opaque ids.
const user = '0190d4a2-0000-7000-8000-000000000012';
const request = (n: number) => `0190d4a2-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`;

describe('heldBy', () => {
  // Each read is its own scoped transaction: all at once would take most of the web app's connection pool.
  it('reads the held requests one after another, never two transactions at once, and keeps their order', async () => {
    let open = 0;
    let most = 0;
    const ports = {
      index: {
        heldBy: async () => [1, 2, 3, 4].map((n) => ({ requestId: request(n), owner: { workspaceId: `w${n}` } })),
      },
      inOwner: async (_owner: unknown, work: (store: unknown) => Promise<unknown>) => {
        most = Math.max(most, ++open);
        await new Promise((resolve) => setTimeout(resolve, 2));
        // Request 3 was deleted meanwhile: it is left out.
        const found = await work({
          find: async (id: string) => (id === request(3) ? null : { number: `CR-${id.slice(-2)}` }),
        });
        open--;
        return found;
      },
    } as unknown as ConsolePorts;
    expect(await consoleUseCases(ports).heldBy(user)).toEqual([
      { requestId: request(1), number: 'CR-01' },
      { requestId: request(2), number: 'CR-02' },
      { requestId: request(4), number: 'CR-04' },
    ]);
    expect(most).toBe(1);
  });
});
