import { describe, expect, it, vi } from 'vitest';
import { supportAccessUseCases, type SupportAccessPorts } from './supportAccess.ts';

// AIV-P2-237: a request is stored only where somebody can answer it. The rest of the use case runs on PostgreSQL
// (tests/integration/src/support-access.test.ts).
const ask = async (admins: string[]) => {
  const insert = vi.fn(async () => {});
  const asked = vi.fn(async () => {});
  const ports = {
    inWorkspace: (_id: string, work: Parameters<SupportAccessPorts['inWorkspace']>[1]) =>
      work(
        { store: { latest: async () => null, insert } as never, status: 'active', adminIds: async () => admins },
        {} as never,
      ),
    audit: { record: async () => {}, recordPlatform: async () => {} },
    hooks: { asked },
    newId: () => 'access-1',
    now: () => new Date('2026-12-30T09:00:00Z'),
  } as unknown as SupportAccessPorts;
  const result = supportAccessUseCases(ports).console.askAccess({
    operatorId: 'pia',
    workspaceId: 'gulf',
    reason: 'Email not delivered',
  });
  return { result, insert, asked };
};

describe('askAccess', () => {
  it('with no active admin is refused and nothing is stored or sent', async () => {
    const { result, insert, asked } = await ask([]);
    await expect(result).rejects.toMatchObject({ code: 'no_admin' });
    expect(insert).not.toHaveBeenCalled();
    expect(asked).not.toHaveBeenCalled();
  });

  it('with an admin stores the request and tells them', async () => {
    const { result, insert, asked } = await ask(['omar']);
    await result;
    expect(insert).toHaveBeenCalledOnce();
    expect(asked).toHaveBeenCalledWith(expect.anything(), expect.anything(), ['omar']);
  });
});
