import { beforeEach, describe, expect, it, vi } from 'vitest';
import CompanyPeopleLayout from './layout.tsx';
import CompanyPeoplePage, { generateMetadata } from './page.tsx';

// AIV-P2-204: a company's people page is for the roles that may see them; anyone else gets a 403 before anything is read.
const operator = vi.fn(async (_action: string): Promise<{ userId: string; role?: string }> => ({ userId: 'rania' }));
const companyPeople = vi.fn(async (_workspaceId: string): Promise<unknown> => null);
// AIV-P2-205: the two cards' reads; each checks its own action on the server (server/operator.test.ts).
const companyPlaces = vi.fn(async (_workspaceId: string): Promise<unknown> => ({ used: 4, places: 10 }));
const companyOwnerCard = vi.fn(async (_workspaceId: string): Promise<unknown> => ({ admins: [] }));

vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  companyPeople: (workspaceId: string) => companyPeople(workspaceId),
  companyPlaces: (workspaceId: string) => companyPlaces(workspaceId),
  companyOwnerCard: (workspaceId: string) => companyOwnerCard(workspaceId),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
}));

const ID = '0190d4a2-0000-7000-8000-000000000012';
const page = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: 'rania' });
});

describe('Scenario: Refused', () => {
  it('the layout, the page and its metadata ask for the right to see a company’s people', async () => {
    expect(await CompanyPeopleLayout({ children: 'page' })).toBe('page');
    await generateMetadata();
    await expect(CompanyPeoplePage(page(ID))).rejects.toThrow('404');
    expect(operator.mock.calls.map(([action]) => action)).toEqual(
      Array.from({ length: 3 }, () => 'company.people_view'),
    );
  });

  // SAFETY: mutation check: removed `await platformOperator('company.people_view')` from the layout, the metadata and the page -> each of the three expectations failed in turn
  it('a Marketing, Quality or View only operator, or a workspace admin, gets 403 and nobody is read', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(CompanyPeopleLayout({ children: 'page' })).rejects.toThrow('403');
    await expect(generateMetadata()).rejects.toThrow('403');
    await expect(CompanyPeoplePage(page(ID))).rejects.toThrow('403');
    expect(companyPeople).not.toHaveBeenCalled();
  });
});

describe('the page is opened by an opaque workspace id only', () => {
  it('a name or any other text in the address is a 404, and nothing is looked up by it', async () => {
    for (const id of ['meridian-talent', 'ayesha@example.com', '../people'])
      await expect(CompanyPeoplePage(page(id))).rejects.toThrow('404');
    expect(companyPeople).not.toHaveBeenCalled();
  });

  it('a workspace that does not exist is a 404', async () => {
    await expect(CompanyPeoplePage(page(ID))).rejects.toThrow('404');
    expect(companyPeople).toHaveBeenCalledWith(ID);
  });
});

/** What the page hands its client for a viewer with this role. */
const cardsFor = async (role: string) => {
  operator.mockResolvedValue({ userId: 'rania', role });
  companyPeople.mockResolvedValue({
    workspace: { id: ID, name: 'Meridian Talent' },
    rows: [],
    now: new Date(0),
    help: 'on',
  });
  const tree = (await CompanyPeoplePage(page(ID))) as { props: { children: { props: Record<string, unknown> }[] } };
  const { places, owner } = tree.props.children[1]?.props ?? {};
  return { places, owner };
};

// AIV-P2-205: "Places" is for a role that may give places, "Change the owner" for one that may change a company's owner.
describe('which role gets which card', () => {
  // SAFETY: mutation check: dropped the `operatorMay(role, 'company.owner')` condition from the page -> this test
  // failed (an Admin was given the "Change the owner" card's data)
  it('an Owner gets both, an Admin the places alone, and Support and Sales neither: nothing is read for them', async () => {
    expect(await cardsFor('owner')).toEqual({ places: { used: 4, places: 10 }, owner: { admins: [] } });
    expect(companyPlaces).toHaveBeenCalledExactlyOnceWith(ID);
    expect(companyOwnerCard).toHaveBeenCalledExactlyOnceWith(ID);
    vi.clearAllMocks();
    expect(await cardsFor('admin')).toEqual({ places: { used: 4, places: 10 }, owner: undefined });
    expect(companyOwnerCard).not.toHaveBeenCalled();
    vi.clearAllMocks();
    for (const role of ['support', 'sales'])
      expect(await cardsFor(role)).toEqual({ places: undefined, owner: undefined });
    expect(companyPlaces).not.toHaveBeenCalled();
    expect(companyOwnerCard).not.toHaveBeenCalled();
  });

  it('a workspace with no subscription, or in the pilot, gives the Places card nothing to show but "Not available"', async () => {
    companyPlaces.mockResolvedValueOnce(null);
    expect((await cardsFor('admin')).places).toBeNull();
  });
});
