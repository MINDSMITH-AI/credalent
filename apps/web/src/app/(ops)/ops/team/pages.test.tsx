import { beforeEach, describe, expect, it, vi } from 'vitest';
import TeamPersonPage, { generateMetadata as personMetadata } from './[operatorId]/page.tsx';
import TeamLayout from './layout.tsx';
import TeamInvitePage from './new/page.tsx';
import TeamPage from './page.tsx';
import TeamRolesPage from './roles/page.tsx';

// AIV-P2-201, AIV-P2-202, AIV-P2-203: the team pages are for the roles that manage the team; anyone else gets a 403
// before the team is read.
const operator = vi.fn(async (_action: string) => ({ userId: 'pia' }));
const teamList = vi.fn(async () => ({ rows: [], now: new Date('2026-12-26T06:00:00Z'), emails: true }));
const teamPerson = vi.fn(async (_operatorId: string): Promise<unknown> => null);

vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  teamList: () => teamList(),
  teamPerson: (operatorId: string) => teamPerson(operatorId),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
}));

const ID = '0190d4a2-0000-7000-8000-000000000012';
const person = (operatorId: string) => ({ params: Promise.resolve({ operatorId }) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: 'pia' });
});

describe('Scenario: Other roles are refused', () => {
  it('the layout and every page ask for the right to manage the team', async () => {
    expect(await TeamLayout({ children: 'page' })).toBe('page');
    await TeamPage();
    await TeamRolesPage();
    await TeamInvitePage();
    await expect(TeamPersonPage(person(ID))).rejects.toThrow('404');
    expect(operator.mock.calls.map(([action]) => action)).toEqual(Array.from({ length: 5 }, () => 'team.manage'));
  });

  // SAFETY: mutation check: removed `await platformOperator('team.manage')` from the layout and from each page -> each of the five expectations failed in turn
  it('Rania K, Support, gets 403 from the layout and from each page, and the team is never read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(TeamLayout({ children: 'page' })).rejects.toThrow('403');
    await expect(TeamPage()).rejects.toThrow('403');
    await expect(TeamRolesPage()).rejects.toThrow('403');
    await expect(TeamInvitePage()).rejects.toThrow('403');
    await expect(TeamPersonPage(person(ID))).rejects.toThrow('403');
    await expect(personMetadata(person(ID))).rejects.toThrow('403');
    expect(teamList).not.toHaveBeenCalled();
    expect(teamPerson).not.toHaveBeenCalled();
  });
});

describe("a person's page is opened by an opaque id only", () => {
  it('an email or any other text in the address is a 404, and nobody is looked up by it', async () => {
    for (const operatorId of ['rania.k@example.com', 'rania', '../roles'])
      await expect(TeamPersonPage(person(operatorId))).rejects.toThrow('404');
    expect(teamPerson).not.toHaveBeenCalled();
  });

  it('the tab title names the section, never the person', async () => {
    teamPerson.mockResolvedValueOnce({ name: 'Rania K', email: 'rania.k@example.com' });
    expect(await personMetadata(person(ID))).toEqual({ title: 'Team member' });
    expect(await personMetadata(person(ID))).toEqual({ title: 'Team' });
  });
});
