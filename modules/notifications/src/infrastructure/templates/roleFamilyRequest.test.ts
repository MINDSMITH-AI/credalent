import { describe, expect, it } from 'vitest';
import type { Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P5-014: a website visitor's role family request, to Credalent's team inbox. Synthetic visitor (personas.md).
const ctx = { locale: 'en' as const, timeZone: 'Asia/Dubai', origin: 'https://credalent.example', synthetic: false };
const nadia: Sender = {
  name: 'Nadia Rahman',
  shortName: 'Nadia',
  email: 'nadia.rahman@example.com',
  workspace: 'Credalent',
};
const data = {
  name: 'Nadia Rahman',
  email: 'nadia.rahman@example.com',
  role: 'Actuarial analyst',
  note: 'We hire 4 a year.',
};

describe('role-family-request template', () => {
  it('names the role, the visitor and their note in the body only; the subject is fixed and replies go to the visitor', async () => {
    const { subject, text, html } = await renderEmail('role-family-request', data, { ...ctx, sender: nadia });
    expect(subject).toBe('A visitor asked for a new job family');
    expect(text).toBe(
      [
        'Sent from the Credalent website',
        '',
        'A NEW JOB FAMILY WAS REQUESTED',
        '',
        'A visitor used “Tell us the role you need” on the website. Reply to this email to answer them within two working days.',
        '',
        'Role: Actuarial analyst',
        'Name: Nadia Rahman',
        'Work email: nadia.rahman@example.com',
        '',
        'Their note:',
        'We hire 4 a year.',
        '',
        '--',
        'Credalent',
        'You are receiving this because a visitor wrote to the Credalent team from the website.',
        'Replies go to Nadia Rahman.',
        'Privacy: https://credalent.example/privacy',
      ].join('\n'),
    );
    expect(html).toContain('Actuarial analyst');
  });

  it('leaves the note out when there is none', async () => {
    const { text } = await renderEmail('role-family-request', { ...data, note: null }, { ...ctx, sender: nadia });
    expect(text).not.toContain('Their note:');
  });
});
