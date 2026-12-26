import { beforeEach, describe, expect, it, vi } from 'vitest';
import TeamLayout from './layout.tsx';
import TeamPage from './page.tsx';
import TeamRolesPage from './roles/page.tsx';

// AIV-P2-201: the team pages are for the roles that manage the team; anyone else gets a 403 before the team is read.
const operator = vi.fn(async (_action: string) => ({ userId: 'pia' }));
const teamList = vi.fn(async () => ({ rows: [], now: new Date('2026-12-26T06:00:00Z') }));

vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  teamList: () => teamList(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: 'pia' });
});

describe('Scenario: Other roles are refused', () => {
  it('the layout and both pages ask for the right to manage the team', async () => {
    expect(await TeamLayout({ children: 'page' })).toBe('page');
    await TeamPage();
    await TeamRolesPage();
    expect(operator.mock.calls.map(([action]) => action)).toEqual(['team.manage', 'team.manage', 'team.manage']);
  });

  // SAFETY: mutation check: removed `await platformOperator('team.manage')` from the layout and from both pages -> each of the three expectations failed in turn
  it('Rania K, Support, gets 403 from the layout and from each page, and the team is never read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(TeamLayout({ children: 'page' })).rejects.toThrow('403');
    await expect(TeamPage()).rejects.toThrow('403');
    await expect(TeamRolesPage()).rejects.toThrow('403');
    expect(teamList).not.toHaveBeenCalled();
  });
});
