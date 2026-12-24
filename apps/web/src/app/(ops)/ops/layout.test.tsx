import { beforeEach, describe, expect, it, vi } from 'vitest';
import OpsLayout from './layout.tsx';

// AIV-P2-035 (ADR-012): the console's layout refuses before it renders anything; each page checks again.
const operator = vi.fn<() => Promise<{ userId: string }>>();

vi.mock('@/server/operator', () => ({ platformOperator: () => operator() }));
vi.mock('@/features/shell/services/request.ts', () => ({ readTheme: async () => 'light' }));
vi.mock('./ConsoleOpened.tsx', () => ({ ConsoleOpened: () => null }));
vi.mock('./OpsShellClient.tsx', () => ({ OpsShellClient: () => null }));

beforeEach(() => {
  operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
});

describe('the console layout (server)', () => {
  // SAFETY: mutation check: removed `await platformOperator()` from the /ops layout -> this test failed
  it('a non-operator is refused', async () => {
    await expect(OpsLayout({ children: 'page' })).rejects.toThrow('403');
  });
});
