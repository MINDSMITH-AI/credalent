import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteLinkInvalid } from '@/features/delete-data/components/DeleteDataPage.tsx';
import { DeleteData } from './DeleteData.tsx';
import DeleteDataRoute from './page.tsx';

// AIV-P2-090: a tampered or expired link shows the neutral page and emails no code. The signature and its expiry are
// proven in modules/notifications (deleteLink.test.ts). Synthetic ids.
const verify = vi.hoisted(() => vi.fn());
const open = vi.hoisted(() => vi.fn(async () => 'sent'));
vi.mock('@/features/delete-data/services/verifyDeleteLink.ts', () => ({
  verifyDeleteLink: verify,
  openDeleteLink: open,
}));
vi.mock('@/features/delete-data/services/limit.ts', () => ({ deleteDataAllowed: async () => true }));
vi.mock('./DeleteData.tsx', () => ({ DeleteData: () => null }));

const route = () => DeleteDataRoute({ params: Promise.resolve({ token: 't' }) } as never);
beforeEach(() => vi.clearAllMocks());

describe('the delete-data route', () => {
  it('a link that does not verify shows the neutral page and opens nothing, so no code is emailed', async () => {
    verify.mockReturnValueOnce(null);
    expect((await route()).props.children.type).toBe(DeleteLinkInvalid);
    expect(open).not.toHaveBeenCalled();
  });

  it('a verified link opens, which emails the code', async () => {
    verify.mockReturnValueOnce({ workspaceId: 'w1', candidateId: 'c1' });
    expect((await route()).type).toBe(DeleteData);
    expect(open).toHaveBeenCalledOnce();
  });
});
