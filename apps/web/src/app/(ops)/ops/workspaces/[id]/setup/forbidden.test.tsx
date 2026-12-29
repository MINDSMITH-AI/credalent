import { describe, expect, it, vi } from 'vitest';
import SetupForbidden from './forbidden.tsx';

// AIV-P2-237: the setup page's 403 names the missing grant, not the operator's role.
const may = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/server/operator', () => ({ consoleOperatorMay: may }));
describe('the setup page’s 403', () => {
  it('a role that may look inside is told it has no support access, inside the shell', async () => {
    const element = await SetupForbidden();
    expect(element.props).toMatchObject({
      inShell: true,
      code: '403',
      title: expect.stringContaining('no support access'),
    });
    expect(may).toHaveBeenCalledWith('workspace.look_inside');
  });

  it('any other role is told its role does not include the page, inside the shell', async () => {
    may.mockResolvedValueOnce(false);
    const element = await SetupForbidden();
    expect(element.props).toMatchObject({ inShell: true, title: expect.stringContaining('Your role') });
  });
});
