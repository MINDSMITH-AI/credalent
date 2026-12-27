import { describe, expect, it } from 'vitest';
import { operatorInvitationData, type Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P2-202, AIV-P2-203: the operator team's invitation and "your role changed". Synthetic cast (personas.md): Pia
// Platform invites Adam W as Sales, and makes Rania K, Support, Quality.

const pia: Sender = {
  name: 'Pia Platform',
  shortName: 'Pia',
  email: 'pia.platform@example.com',
  workspace: 'Credalent',
};
const ctx = { locale: 'en' as const, timeZone: 'Asia/Dubai', origin: 'https://credalent.example', synthetic: false };
const link = 'https://credalent.example/invite/team?token=c3ludGhldGlj';
const footer = (reason: string) => [
  '',
  '--',
  'Credalent',
  reason,
  'Replies go to Pia Platform.',
  'Privacy: https://credalent.example/privacy',
];
const invitation = {
  role: 'sales' as const,
  lastDay: null,
  expiresAt: new Date('2027-01-02T09:00:00.000Z'),
  link,
};

describe('operator-invitation template', () => {
  it('Scenario: Invite two people: each email names the role, the 7 days and the link', async () => {
    const { subject, text, html } = await renderEmail('operator-invitation', invitation, { ...ctx, sender: pia });
    expect(subject).toBe('You are invited to the Credalent team');
    expect(text).toBe(
      [
        'Sent by Pia Platform, Credalent',
        '',
        'PIA PLATFORM INVITED YOU TO THE CREDALENT TEAM',
        '',
        'You will join as Sales. Brings in new companies.',
        '',
        'Sign in with this email address and two-step sign-in. Joining the team gives no access to any workspace or candidate.',
        '',
        'Note: *Accept before 2 January 2027.* The link works once.',
        '',
        'Join the team:',
        link,
        ...footer('You are receiving this because someone on the Credalent team invited this email address.'),
      ].join('\n'),
    );
    expect(html).toContain(`href="${link.replaceAll('&', '&amp;')}"`);
  });

  it('Scenario: Access ends by itself: an invitation with a last day says when access stops', async () => {
    const { text } = await renderEmail(
      'operator-invitation',
      { ...invitation, lastDay: new Date('2027-01-31T12:00:00.000Z') },
      { ...ctx, sender: pia },
    );
    expect(text).toContain('Your access stops by itself after 31 January 2027.');
  });

  it('refuses a role the team does not have', () => {
    expect(operatorInvitationData.safeParse({ ...invitation, role: 'recruiter' }).success).toBe(false);
  });
});

describe('operator-role-changed template', () => {
  it('Scenario: Change a role: Rania is told at once, from Support to Quality', async () => {
    const { subject, text } = await renderEmail(
      'operator-role-changed',
      { from: 'support', to: 'quality', link: 'https://credalent.example/ops' },
      { ...ctx, sender: pia },
    );
    expect(subject).toBe('Your role on the Credalent team changed');
    expect(text).toBe(
      [
        'Sent by Pia Platform, Credalent',
        '',
        'YOUR ROLE CHANGED',
        '',
        'Pia Platform changed your role from Support to Quality. It applies at once.',
        '',
        'Quality: Keeps skills and scoring right.',
        '',
        'Open the console:',
        'https://credalent.example/ops',
        ...footer('You are receiving this because you are on the Credalent team.'),
      ].join('\n'),
    );
  });
});

// SAFETY: mutation check: appended sender.name to the subject in OperatorTeam.tsx -> this test failed
describe('Scenario: Email subjects name no one', () => {
  it('neither subject names the inviter, the invited person or an address', async () => {
    for (const [template, data] of [
      ['operator-invitation', invitation],
      ['operator-role-changed', { from: 'support', to: 'quality', link }],
    ] as const) {
      const { subject } = await renderEmail(template, data, { ...ctx, sender: pia });
      expect(subject).not.toMatch(/Pia|Platform|Adam|Rania|example\.com/);
    }
  });
});
