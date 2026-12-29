import { describe, expect, it, vi } from 'vitest';

// AIV-P5-061: what the emailed link's page hands its view. Synthetic only.

const { identityLinkAllowed, readIdentityLink } = vi.hoisted(() => ({
  identityLinkAllowed: vi.fn(),
  readIdentityLink: vi.fn(),
}));
vi.mock('@/features/candidate-account/services/limit.ts', () => ({ identityLinkAllowed }));
vi.mock('@/server/candidatePrivacy', () => ({ readIdentityLink }));
vi.mock('@/server/flags', () => ({ candidateSite: () => {} }));
vi.mock('./[token]/ConfirmIdentityView.tsx', () => ({ ConfirmIdentityView: () => null }));

const { default: Page } = await import('./[token]/page.tsx');
const open = async () =>
  (await Page({ params: Promise.resolve({ token: 'a'.repeat(43) }), searchParams: Promise.resolve({}) })).props;

describe('Feature: The identity link', () => {
  it('a visit over the rate limit says so, never that the link is not valid, and reads nothing', async () => {
    identityLinkAllowed.mockResolvedValue(false);
    expect(await open()).toMatchObject({ opened: 'limited', kind: undefined });
    expect(readIdentityLink).not.toHaveBeenCalled();
  });
});
