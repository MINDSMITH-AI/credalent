import { expect, it, vi } from 'vitest';
import { requestData } from './privacyRequest.ts';

// AIV-P5-061: no export is offered while no export file can be made.
const requestMyData = vi.hoisted(() => vi.fn(async () => 'sent'));
vi.mock('@credalent/observability', () => ({ log: { error: vi.fn() } }));
vi.mock('@/server/flags', () => ({ candidateSite: () => {} }));
vi.mock('@/server/candidateAuth', () => ({ getCandidateSessionUserId: async () => 'sara' }));
vi.mock('@/server/candidateAccounts', () => ({ identityEmail: async () => 'sara.alqahtani@example.com' }));
vi.mock('@/server/candidatePrivacy', () => ({ requestMyData, confirmIdentity: vi.fn() }));
vi.mock('./limit.ts', () => ({ dataRequestAllowed: () => true, identityLinkAllowed: async () => true }));

it('an export sent to the action is refused and nothing is asked of the server', async () => {
  expect(await requestData({ kind: 'export' })).toBe('failed');
  expect(await requestData({ kind: 'export', description: 'My data' })).toBe('failed');
  expect(requestMyData).not.toHaveBeenCalled();
  expect(await requestData({ kind: 'correct', description: 'My notice period is 30 days' })).toBe('sent');
});
