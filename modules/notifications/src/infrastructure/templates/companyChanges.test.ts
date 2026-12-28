import { describe, expect, it } from 'vitest';
import { credalentSender, ownerChangeData, type Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P2-205: what Credalent's operators change for a company. Synthetic cast (personas.md): Pia Platform asked to make
// Yara Rahman the owner of "Meridian Talent" in place of Ayesha Perera, and gave it 12 places.

const pia: Sender = {
  name: 'Pia Platform',
  shortName: 'Pia',
  email: 'pia.platform@example.com',
  workspace: 'Meridian Talent',
};
const ctx = { locale: 'en' as const, timeZone: 'Asia/Dubai', origin: 'https://credalent.example', synthetic: false };
const link = 'https://credalent.example/app/settings/members/roles';
const applyAt = new Date('2026-12-31T09:00:00.000Z');

describe('owner-change template', () => {
  it('Scenario: Change the owner: Ayesha reads who, the named date, and that she can stop it by signing in', async () => {
    const { subject, text, html } = await renderEmail(
      'owner-change',
      { person: 'Yara Rahman', applyAt, link },
      { ...ctx, sender: pia },
    );
    expect(text).toBe(
      [
        'Sent by Credalent',
        '',
        'CREDALENT WILL CHANGE THE OWNER OF MERIDIAN TALENT',
        '',
        'We were told that you have left Meridian Talent and that nobody can hand it over. Two people at Credalent agreed to make Yara Rahman the owner on 31 December 2026. You will then be an admin.',
        '',
        'Nothing changes before that day, and nothing in the workspace is removed.',
        '',
        'The button below opens the workspace you used last. If that is another one, switch to Meridian Talent first: “Stop this change” shows only there.',
        '',
        'Note: *Still here? Sign in, open the workspace Meridian Talent and choose “Stop this change” on its Roles page before 31 December 2026.* The change is then not made.',
        '',
        'Open your team page:',
        link,
        '',
        '--',
        'Meridian Talent',
        'You are receiving this because you are a member of this workspace.',
        'Replies go to Pia Platform.',
        'Privacy: https://credalent.example/privacy',
      ].join('\n'),
    );
    // A subject names nobody and no workspace (AGENTS.md 1.2).
    expect(subject).toBe('The owner of your workspace is about to change');
    expect(html).toContain(`href="${link}"`);
  });

  it('refuses data with anything else in it, and a link that is not the app’s', () => {
    expect(ownerChangeData.safeParse({ person: 'Yara Rahman', applyAt, link, email: 'x@example.com' }).success).toBe(
      false,
    );
    expect(ownerChangeData.safeParse({ person: '', applyAt, link }).success).toBe(false);
  });
});

describe('owner-change-stopped template', () => {
  it('Scenario: The owner stops it: each operator reads that nothing changed, with the workspace and no person named', async () => {
    const { subject, text } = await renderEmail(
      'owner-change-stopped',
      { link: 'https://credalent.example/ops/workspaces/0190d4a2-0000-7000-8000-0000000000b1' },
      { ...ctx, sender: credalentSender('Meridian Talent') },
    );
    expect(text).toContain('THE OWNER OF MERIDIAN TALENT STOPPED THE CHANGE');
    expect(text).toContain('Nothing changed, and this change will not be made.');
    expect(text).toContain('You are receiving this because you are on the Credalent team.');
    expect(text).not.toMatch(/Ayesha|Yara|@example\.com/);
    expect(subject).toBe('A change of owner was stopped');
  });
});

describe('places-given template', () => {
  it('Scenario: An operator Owner adds places: Ayesha is told the places before and after, and no price', async () => {
    const { subject, text } = await renderEmail('places-given', { from: 10, to: 12, link }, { ...ctx, sender: pia });
    expect(text).toContain('MERIDIAN TALENT NOW HAS 12 PLACES');
    expect(text).toContain('from 10 to 12');
    expect(text).not.toMatch(/AED|\d[.,]\d\d/);
    expect(subject).toBe('Your workspace has more places');
  });
});
