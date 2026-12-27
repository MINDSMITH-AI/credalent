import { describe, expect, it } from 'vitest';
import { shellMember } from './shell.ts';

const member = (role: Parameters<typeof shellMember>[0]['role']) =>
  shellMember({
    name: 'Ayesha Perera',
    role,
    workspaceId: 'w1',
    workspaceName: 'Gulf Talent Partners',
    synthetic: true,
    status: 'active',
  });

// AIV-P2-206: who gets the recruiter screens. Written without the workspaces module's helpers, because this file is in
// every page's browser bundle; this test keeps it in step with them.
describe('shellMember', () => {
  it.each([
    // AIV-P2-208: `admin` is the owner and admins, who see "Team" in the sidebar.
    // SAFETY: mutation check: gave a recruiter the admin capability in shellMember -> this test failed
    ['owner', ['member', 'recruiter', 'admin']],
    ['admin', ['member', 'recruiter', 'admin']],
    ['recruiter', ['member', 'recruiter']],
    ['hiring_owner', ['member']],
    ['interviewer', ['member']],
  ] as const)('a %s has the capabilities %j', (role, capabilities) => {
    expect(member(role).capabilities).toEqual(capabilities);
  });
});
