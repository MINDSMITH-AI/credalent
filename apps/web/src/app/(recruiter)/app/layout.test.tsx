import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import RecruiterLayout from './layout.tsx';

// AIV-P0-010, AIV-P2-058: a signed-in user with no workspace is told so; a platform operator goes to the console.
const state = vi.hoisted(() => ({ operator: false }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => 'u1',
  getIdentity: () => ({ getUser: async () => ({ email: 'huda@example.com', displayName: 'Huda' }) }),
}));
vi.mock('@/features/shell/services/request.ts', () => ({ currentMember: async () => null }));
vi.mock('@/server/operator', () => ({ isPlatformOperator: async () => state.operator }));
vi.mock('@/server/jobs', () => ({ getCatalogue: () => ({ getPublishedCatalogue: async () => null }) }));
vi.mock('@credalent/jobs', async (actual) => ({
  ...(await actual<typeof import('@credalent/jobs')>()),
  jobTypeChoices: () => [],
}));

describe('a signed-in user with no workspace', () => {
  // SAFETY: mutation check: made the /app no-workspace redirect to /ops unconditional (dropped isPlatformOperator,
  // AIV-P2-058) -> this test failed
  it('gets the page that says so, not the console', async () => {
    state.operator = false;
    const page = (await RecruiterLayout({ children: null })) as ReactElement<{
      title: string;
      children: ReactElement<{ children: string }>[];
    }>;
    expect(page.props.title).toBe('Create workspace');
    expect(page.props.children[1]?.props.children).toBe(
      'Joining a team instead? Ask your workspace admin to add you to their workspace.',
    );
  });

  it('goes to the console when they are a platform operator', async () => {
    state.operator = true;
    await expect(RecruiterLayout({ children: null })).rejects.toThrow('NEXT_REDIRECT;/ops');
  });
});
