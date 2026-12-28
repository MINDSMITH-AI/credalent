import { describe, expect, it } from 'vitest';
import { signInHelpData, type Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P2-204: "How to sign in", from an operator to a member of a customer company. Synthetic cast (personas.md): Rania
// K, on Credalent support, helps Olivia Thompson of Meridian Talent.

const rania: Sender = { name: 'Rania K', shortName: 'Rania', email: 'rania.k@example.com', workspace: 'Credalent' };
const ctx = { locale: 'en' as const, timeZone: 'Asia/Dubai', origin: 'https://credalent.example', synthetic: false };
const link = 'https://credalent.example/sign-in';

/** The addresses the email carries of its own, without the layout's privacy page. */
const mine = (found: string[]) => found.filter((url) => !url.endsWith('/privacy'));

describe('sign-in-help template', () => {
  it('Scenario: Help someone sign in: the email has the sign-in page and how to set a new password', async () => {
    const { subject, text, html } = await renderEmail('sign-in-help', { link }, { ...ctx, sender: rania });
    expect(subject).toBe('How to sign in to Credalent');
    expect(text).toBe(
      [
        'Sent by Rania K, Credalent',
        '',
        'HOW TO SIGN IN TO CREDALENT',
        '',
        'Rania K on the Credalent team sent you this to help you sign in.',
        '',
        'Open the sign-in page and enter this email address.',
        '',
        'Forgot your password? You set a new one on the page where you enter it.',
        '',
        'Note: This email holds no password and no link that signs you in. Nobody at Credalent will ask for your password.',
        '',
        'Open the sign-in page:',
        link,
        '',
        '--',
        'Credalent',
        'You are receiving this because the Credalent team was asked to help you sign in.',
        'Replies go to Rania K.',
        'Privacy: https://credalent.example/privacy',
      ].join('\n'),
    );
    expect(html).toContain(`href="${link}"`);
  });

  // SAFETY: mutation check: removed the .refine from signInHelpData -> this test failed
  it('Scenario: the email holds no password, token or sign-in link: only the sign-in page itself is accepted', () => {
    expect(signInHelpData.safeParse({ link }).success).toBe(true);
    for (const bad of [
      `${link}?token=c3ludGhldGlj`,
      `${link}?next=%2Fapp`,
      `${link}#c3ludGhldGlj`,
      'https://credalent.example/invite?token=c3ludGhldGlj',
      'https://credalent.example/sign-in/callback',
      'https://user:secret@credalent.example/sign-in',
    ])
      expect(signInHelpData.safeParse({ link: bad }).success, bad).toBe(false);
    expect(signInHelpData.safeParse({ link, token: 'c3ludGhldGlj' }).success).toBe(false);
  });

  it('carries one address only, the sign-in page, in the text and the HTML', async () => {
    const { text, html } = await renderEmail('sign-in-help', { link }, { ...ctx, sender: rania });
    expect(mine(text.match(/https?:\/\/\S+/g) ?? [])).toEqual([link]);
    const hrefs = [...html.matchAll(/href="(https?:\/\/[^"]+)"/g)].map((m) => m[1] ?? '');
    expect([...new Set(mine(hrefs))]).toEqual([link]);
  });

  // SAFETY: mutation check: appended sender.name to the subject in SignInHelp.tsx -> this test failed
  it('Scenario: the subject names no one', async () => {
    const { subject } = await renderEmail('sign-in-help', { link }, { ...ctx, sender: rania });
    expect(subject).not.toMatch(/Rania|Olivia|Meridian|example\.com/);
  });
});
