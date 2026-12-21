import { describe, expect, it, vi } from 'vitest';
import { generateMetadata } from './metadata.ts';

const read = vi.hoisted(() => ({ access: vi.fn(), profile: vi.fn(), roles: vi.fn() }));
vi.mock('@/features/evidence-profile/services/loadProfileAccess.ts', () => ({ loadProfileAccess: read.access }));
vi.mock('@/features/evidence-profile/services/loadProfile.ts', () => ({ loadProfile: read.profile }));
vi.mock('@/features/evidence-profile/services/loadHistory.ts', () => ({ loadRoles: read.roles }));

const person = '3f1b9a2e-6c4d-4e8a-9b7f-1a2b3c4d5e6f';
const job = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const props = (search: Record<string, string>, id = person) =>
  ({ params: Promise.resolve({ candidateId: id }), searchParams: Promise.resolve(search) }) as never;

describe('candidate profile title (AIV-P1-709)', () => {
  // SAFETY: mutation check: metadata back on loadProfile -> this test failed (the profile and roles were read)
  it('is the static title and never reads the profile or the roles', async () => {
    read.access.mockResolvedValue('ok');
    expect((await generateMetadata(props({ job }))).title).toBe('Candidate profile');
    expect((await generateMetadata(props({}))).title).toBe('Candidate profile');
    expect(read.profile).not.toHaveBeenCalled();
    expect(read.roles).not.toHaveBeenCalled();
  });

  it('answers 404 and 403 from the light access read', async () => {
    read.access.mockResolvedValueOnce('notFound');
    await expect(generateMetadata(props({ job }))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    read.access.mockResolvedValueOnce('forbidden');
    expect((await generateMetadata(props({ job }))).title).toBe('No access');
    read.access.mockResolvedValueOnce('notFound');
    await expect(generateMetadata(props({}))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(read.access).toHaveBeenLastCalledWith(person, undefined);
  });
});
