import { describe, expect, it } from 'vitest';
import { renderText } from '../../application/emails.ts';
import { type RecruiterMessageData, type Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P2-074: a recruiter's own message against the EMessage artboard. Synthetic cast (personas.md).

const layla: Sender = {
  name: 'Layla Haddad',
  shortName: 'Layla',
  email: 'layla.haddad@example.com',
  workspace: 'Gulf Talent Partners',
};
const ctx = {
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender: layla,
};
const deleteUrl = 'https://credalent.example/l/delete/c2lnbmVkLXRva2Vu';
const data: RecruiterMessageData = {
  jobTitle: 'Senior AI Engineer',
  firstName: 'Sara',
  subject: 'Round 2 interviews have moved: Senior AI Engineer',
  body: [
    'Round 2 interviews have moved from the week of 24 November to the week of 1 December, because the hiring owner is travelling. Nothing else has changed. Your application and your evidence are exactly where they were.',
    'Layla will send interview times on Monday 24 November.',
  ].join('\n\n'),
  deleteUrl,
};

describe('recruiter-message template', () => {
  it('renders the plain text as EMessage: the heading from the subject, the greeting and "Reply to Layla:"', async () => {
    const { subject, text } = await renderEmail('recruiter-message', data, ctx);
    expect(subject).toBe('Round 2 interviews have moved: Senior AI Engineer');
    await expect(text).toMatchFileSnapshot('__snapshots__/recruiter-message.txt');
    expect(text).toContain('ROUND 2 INTERVIEWS HAVE MOVED\n');
    expect(text).toContain('Dear Sara,');
    expect(text).toContain(
      'Layla Haddad at Gulf Talent Partners is writing about your application for Senior AI Engineer.',
    );
    // The reply link carries no candidate data: the recruiter's own address, which the reply-to already holds.
    expect(text).toContain('Reply to Layla: mailto:layla.haddad@example.com');
    expect(text).toContain(`Ask us to delete your data: ${deleteUrl}`);
  });

  it('renders the HTML with each paragraph, the reply button and nothing highlighted', async () => {
    const { html } = await renderEmail('recruiter-message', data, ctx);
    await expect(html).toMatchFileSnapshot('__snapshots__/recruiter-message.html.snap');
    expect(html).toContain('Round 2 interviews have moved</h1>');
    expect(html).toContain('Layla will send interview times on Monday 24 November.');
    expect(html).toContain('href="mailto:layla.haddad@example.com"');
    expect(html).not.toContain('class="e-hl"');
  });

  it('keeps a subject that does not end with the job as the heading, and greets a person with no name', async () => {
    const { text } = await renderEmail(
      'recruiter-message',
      { ...data, subject: 'A note on your interview', firstName: null },
      ctx,
    );
    expect(text).toContain('A NOTE ON YOUR INTERVIEW\n');
    expect(text).toContain('Hello,');
  });

  it('"Copy email" is the plain text of the email', async () => {
    const render = (t: Parameters<typeof renderEmail>[0], d: Parameters<typeof renderEmail>[1], who: Sender) =>
      renderEmail(t, d, { ...ctx, sender: who });
    expect(await renderText(render, 'recruiter-message', data, layla, 'Asia/Dubai')).toBe(
      (await renderEmail('recruiter-message', data, ctx)).text,
    );
  });
});
