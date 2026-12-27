import { beforeEach, describe, expect, it, vi } from 'vitest';
import ListLayout from './(list)/layout.tsx';
import TeamLayout from './layout.tsx';
import TeamImportLayout from './import/layout.tsx';
import PersonLayout from './[userId]/layout.tsx';
import AddPeopleLayout from './new/layout.tsx';

// AIV-P2-208, AIV-P2-209, AIV-P2-212: the list streams a loading state, so only a layout's check comes before it and keeps the
// status 403. Who holds each action is the permission map's (modules/workspaces); the loaders check again.
const state = vi.hoisted(() => ({ locked: false, refused: [] as string[], asked: [] as string[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/workspace', () => ({
  settingsLocked: async () => state.locked,
  getWorkspaces: () => ({
    authorize: async (_ctx: unknown, action: string) => {
      state.asked.push(action);
      // As inActiveWorkspace answers the module's ForbiddenError.
      if (state.refused.includes(action)) throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
    },
  }),
  inActiveWorkspace: async (fn: (ctx: object) => Promise<unknown>) => ({ value: await fn({}) }),
}));

beforeEach(() => Object.assign(state, { locked: false, refused: [], asked: [] }));

describe('Scenario: Other roles are refused, above any loading state', () => {
  const layouts = [
    ['Team and Roles', TeamLayout, 'team.roles'],
    ['the team list', ListLayout, 'member.invite'],
    ['Add people', AddPeopleLayout, 'member.invite'],
    ['Add many at once', TeamImportLayout, 'member.invite'],
    ['one person', PersonLayout, 'member.invite'],
  ] as const;

  // SAFETY: mutation check: removed the authorize call from teamGate -> every row failed (the children were rendered)
  it.each(layouts)('%s: a role without %3$s gets 403 and no page', async (_name, Layout, action) => {
    state.refused = [action];
    await expect(Layout({ children: 'page' })).rejects.toThrow('403');
    expect(state.asked).toEqual([action]);
  });

  it.each(layouts)('%s: a role with it gets the page', async (_name, Layout, action) => {
    expect(await Layout({ children: 'page' })).toBe('page');
    expect(state.asked).toEqual([action]);
  });

  it('an admin with no second factor is asked nothing: the Settings layout shows the locked page', async () => {
    state.locked = true;
    expect(await TeamLayout({ children: 'page' })).toBe('page');
    expect(state.asked).toEqual([]);
  });
});
