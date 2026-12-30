import { getTranslations } from '@credalent/i18n';
import { ROLES, WorkspacePausedError, type WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { describe, expect, it } from 'vitest';
import { acceptView } from '@/features/members/domain/accept.ts';
import { canOpen, navigation } from '@/features/shell/domain/navigation.ts';
import { shellMember } from '@/features/shell/domain/shell.ts';
import { firstName, firstSteps, jobsStep, ROLE_CAN, roleCan } from './join.ts';

// AIV-P2-217. Synthetic cast.

// The module's own `authorize`, which reads the real permission table; it touches no database for these calls. In a
// suspended workspace a write the role holds is refused as "paused", and one it does not hold as a plain 403, before
// any job grant is read: that tells the two apart for every role. So each claimed action must be a write.
const { authorize } = createWorkspaces({} as never, {} as never);
const holds = (role: string, action: Parameters<typeof authorize>[1]) =>
  authorize({ userId: 'u', workspaceId: 'w', role, status: 'suspended', tx: {} } as WorkspaceContext, action).then(
    () => 'allowed while suspended: a read, which this check cannot tell apart',
    (error: unknown) => error instanceof WorkspacePausedError,
  );

const job = (stage: string, approved: boolean) =>
  ({ stage, rubric: { approved } }) as Parameters<typeof jobsStep>[0][number];

describe('"As a <role> you can"', () => {
  it('every role of the workspaces module has its lines, and so has the owner of ADR-029', () => {
    expect(Object.keys(ROLE_CAN)).toEqual(expect.arrayContaining([...ROLES, 'owner']));
  });

  // A role the permission table does not know yet (`owner`, until ADR-029's lands) is skipped, and checked once it does.
  it.each(Object.entries(ROLE_CAN).filter(([role]) => (ROLES as readonly string[]).includes(role)))(
    'each line for %s claims only what the permission table gives that role',
    async (role, lines) => {
      expect(lines.length).toBeGreaterThan(0);
      for (const { line, actions } of lines)
        for (const action of actions) expect([line, action, await holds(role, action)]).toEqual([line, action, true]);
    },
  );

  it('the check refuses a claim the role does not hold', async () => {
    expect(await holds('interviewer', 'job.create')).toBe(false);
    expect(await holds('hiring_owner', 'decision.record')).toBe(false);
    expect(await holds('recruiter', 'member.invite')).toBe(false);
  });

  it('a role this page does not know gets no lines, never a crash', () => {
    expect(roleCan('auditor')).toBeNull();
    expect(roleCan('toString')).toBeNull();
    expect(roleCan('owner')?.lines).toBe(ROLE_CAN.admin);
  });

  it('every title and line has its words, and the panel keeps who decides', async () => {
    const t = await getTranslations('en', 'UTC');
    for (const [role, lines] of Object.entries(ROLE_CAN) as [keyof typeof ROLE_CAN, (typeof ROLE_CAN)['admin']][]) {
      expect(t(`join.can.title.${role}`)).toMatch(/^As an? .+ you can$|^As the owner you can$/);
      for (const { line } of lines) expect(t(`join.can.lines.${line}`)).not.toBe('');
    }
    expect(t('join.can.decide')).toBe('People decide. Credalent only suggests, and never rejects anyone.');
  });
});

describe('first steps', () => {
  // Scenario: First steps fit the role.
  it.each(ROLES)('a new %s is linked to no page they cannot open', (role) => {
    const { capabilities } = shellMember({
      name: 'Hana Nasser',
      role,
      workspaceId: 'w',
      workspaceName: 'Meridian Talent',
      synthetic: true,
      status: 'active',
    });
    const mayOpen = (id: string) => navigation.some((s) => s.id === id && canOpen(s, capabilities, new Set()));
    for (const { href } of firstSteps(mayOpen('notifications')).filter((step) => step.href.startsWith('/app'))) {
      const screen = navigation.find((s) => s.path === href);
      expect(screen && canOpen(screen, capabilities, new Set())).toBe(true);
    }
  });

  it('the notification choices are listed only to a member who may open them', () => {
    expect(firstSteps(true).map((step) => step.id)).toEqual(['jobs', 'score', 'notify']);
    expect(firstSteps(false).map((step) => step.id)).toEqual(['jobs', 'score']);
  });

  it('the jobs count and the tab it opens agree: open jobs, or the drafts when none is open yet', () => {
    expect(jobsStep([job('open', true), job('open', false), job('closed', true)])).toEqual({
      count: 1,
      href: '/app/jobs',
    });
    expect(jobsStep([job('open', false), job('open', false), job('closed', true)])).toEqual({
      count: 2,
      href: '/app/jobs?filter=drafts',
    });
    expect(firstSteps(false, '/app/jobs?filter=drafts')[0]).toEqual({ id: 'jobs', href: '/app/jobs?filter=drafts' });
  });

  it('greets by first name, and never by an email', () => {
    expect(firstName('Hana Nasser')).toBe('Hana');
    expect(firstName('  Hana ')).toBe('Hana');
    expect(firstName('hana@example.com')).toBeNull();
    expect(firstName(' ')).toBeNull();
    expect(firstName(null)).toBeNull();
  });
});

describe('what the invitation page shows', () => {
  const open = { state: 'open', email: 'hana@example.com' } as const;

  it.each(['expired', 'revoked', 'accepted'] as const)(
    'a link that is %s is no longer valid, signed in or not',
    (state) => {
      expect(acceptView({ ...open, state }, null)).toBe('invalid');
      expect(acceptView({ ...open, state }, 'hana@example.com')).toBe('invalid');
    },
  );

  it('a link that matches nothing is no longer valid', () => {
    expect(acceptView(null, 'hana@example.com')).toBe('invalid');
  });

  // SAFETY: mutation check: made acceptView return 'join' for any signed-in email -> this test failed
  it('only the invited address is offered "Join"; another account is told so', () => {
    expect(acceptView(open, null)).toBe('signIn');
    expect(acceptView(open, ' Hana@Example.com ')).toBe('join');
    expect(acceptView(open, 'ayesha@example.com')).toBe('otherEmail');
  });
});
