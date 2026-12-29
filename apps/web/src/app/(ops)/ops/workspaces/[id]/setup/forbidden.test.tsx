import { describe, expect, it, vi } from 'vitest';
import SetupForbidden from './forbidden.tsx';

// AIV-P2-237: the setup page's 403 names the missing grant, not the operator's role.
const may = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/server/operator', () => ({ consoleOperatorMay: may, isConsoleOperator: async () => true }));
describe('the setup page’s 403', () => {
  it('a role that may look inside is told it has no support access', async () => {
    const element = await SetupForbidden();
    expect(element.props).toMatchObject({ code: '403', title: expect.stringContaining('no support access') });
    expect(may).toHaveBeenCalledWith('workspace.look_inside');
  });

  it('any other role gets the console’s own 403', async () => {
    may.mockResolvedValueOnce(false);
    const element = await SetupForbidden();
    expect((element.type as { name: string }).name).toBe('OpsForbidden');
  });
});
