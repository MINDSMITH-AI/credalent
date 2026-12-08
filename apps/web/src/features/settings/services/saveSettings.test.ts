import { DEFAULT_SETTINGS } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSettings } from './saveSettings.ts';

// AIV-P1-108, AIV-P1-301: a refused "Save defaults" or "Save timings" sends the member to the 403 page. The workspaces
// module is replaced; its admin check is mutation-checked in tests/integration/src/workspaces.test.ts.
const inActiveWorkspace = vi.hoisted(() => vi.fn());
vi.mock('@/server/workspace', () => ({ getWorkspaces: () => ({}), inActiveWorkspace }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

beforeEach(() => vi.clearAllMocks());

describe('the save settings action', () => {
  // SAFETY: mutation check: deleted refusedToNoAccess(error) -> this test failed (the 403 digest was rethrown)
  it('a member who may not change settings is sent to the 403 page', async () => {
    inActiveWorkspace.mockRejectedValueOnce(
      Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' }),
    );
    await expect(saveSettings({ evidenceFollowUpMax: 1 })).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  it('no active workspace goes to the 403 page', async () => {
    inActiveWorkspace.mockResolvedValueOnce(null);
    await expect(saveSettings({ evidenceFollowUpMax: 1 })).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  it('refuses a key no section saves, such as the connector switch, before anything runs', async () => {
    await expect(saveSettings({ connectorEnabled: true } as never)).rejects.toThrow();
    expect(inActiveWorkspace).not.toHaveBeenCalled();
  });

  it('saves for a member who may', async () => {
    inActiveWorkspace.mockResolvedValueOnce({ value: DEFAULT_SETTINGS });
    expect(await saveSettings({ evidenceFollowUpMax: 1 })).toEqual(DEFAULT_SETTINGS);
  });
});
