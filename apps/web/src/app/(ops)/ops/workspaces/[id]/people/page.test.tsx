import { beforeEach, describe, expect, it, vi } from 'vitest';
import CompanyPeopleLayout from './layout.tsx';
import CompanyPeoplePage, { generateMetadata } from './page.tsx';

// AIV-P2-204: a company's people page is for the roles that may see them; anyone else gets a 403 before anything is read.
const operator = vi.fn(async (_action: string) => ({ userId: 'rania' }));
const companyPeople = vi.fn(async (_workspaceId: string): Promise<unknown> => null);

vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  companyPeople: (workspaceId: string) => companyPeople(workspaceId),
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
