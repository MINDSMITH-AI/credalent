import { describe, expect, it } from 'vitest';
import { packSharedData, type PackSharedData, type Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P2-013: the email to a client a recruiter shared a decision pack with, against the EPack artboard
// (docs/01-design/artboards/EPack.dc.html). Synthetic cast only.

const sender: Sender = {
  name: 'Layla Haddad',
  shortName: 'Layla',
  email: 'layla.haddad@example.com',
  workspace: 'Gulf Talent Partners',
};
const data: PackSharedData = {
  jobTitle: 'Senior AI Engineer',
  count: 3,
  competencies: 6,
  expiresAt: new Date('2026-12-01T08:00:00Z'),
  link: 'https://credalent.example/share/9fK2xQ7mT4vB9fK2xQ7mT4vB9fK2xQ7mT4vB9fK2xQ7',
};
const ctx = {
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender,
};

describe('pack-shared template', () => {
  it('renders the EPack plain-text version: counts and the job only, no candidate evidence', async () => {
    const { subject, text } = await renderEmail('pack-shared', data, ctx);
    expect(subject).toBe('Shortlist ready for your decision: Senior AI Engineer');
    expect(text).toBe(
      [
        'Sent by Layla Haddad at Gulf Talent Partners through Credalent',
        '',
        'SENIOR AI ENGINEER',
        '',
        'Decision needed · Shortlist',
        '',
        'Hello,',
        '',
        'Layla Haddad at Gulf Talent Partners prepared a shortlist of 3 for Senior AI Engineer. Open it to choose who to interview.',
        '',
        'For each candidate you will see what their work shows against the 6 competencies, and what still rests on their word.',
        '',
        'Note: Credalent recommends. You decide. No candidate is contacted from the shortlist page.',
        '',
        'Review the shortlist:',
        data.link,
        '',
        '*The link works until 1 December 2026.* Ask the recruiter for a new one after that. It is for your use only: please do not forward this email or the link.',
        '',
        'Best wishes,',
        'Layla Haddad',
        'Gulf Talent Partners',
        '',
        '--',
        'Gulf Talent Partners',
        'You are receiving this because a recruiter shared a shortlist with you.',
        'Replies go to Layla Haddad.',
        'Privacy: https://credalent.example/privacy',
        '',
        'Powered by Credalent',
      ].join('\n'),
    );
  });

  it('renders the HTML with the preheader, the role as the heading and one button to the link', async () => {
    const { html } = await renderEmail('pack-shared', data, ctx);
    expect(html).toContain('3 candidates, with what is backed and what still needs testing.');
    expect(html).toMatch(/<h1 class="e-h1 e-text"[^>]*>Senior AI Engineer<\/h1>/);
    expect(html.split(`href="${data.link}"`).length - 1).toBe(1);
    expect(html).toContain('Review the shortlist');
  });

  it("greets the recipient by name and puts the recruiter's note in place of the standard introduction", async () => {
    const note = 'Three strong people for the evaluation work.\n\nI would start with the first two.';
    const { html, text } = await renderEmail('pack-shared', { ...data, recipientName: 'Huda Client', note }, ctx);
    for (const body of [html, text]) {
      expect(body).toContain('Hello Huda Client,');
      expect(body).toContain('Three strong people for the evaluation work.');
      expect(body).toContain('I would start with the first two.');
      expect(body).toContain(
        'The shortlist for Senior AI Engineer has 3 candidates. Open it to choose who to interview.',
      );
      expect(body).not.toContain('prepared a shortlist of 3');
    }
    // The plain text holds every line the HTML shows, in its order.
    expect(text.indexOf('Hello Huda Client,')).toBeLessThan(text.indexOf('Three strong people'));
    expect(text.indexOf('I would start')).toBeLessThan(text.indexOf('Review the shortlist:'));
  });

  it('states the expiry as what to act before, asks to keep it private, and signs with the recruiter and agency', async () => {
    const { html, text } = await renderEmail('pack-shared', data, ctx);
    expect(html).toMatch(/class="e-hl"[^>]*>The link works until 1 December 2026\.<\/span>/);
    expect(html).toContain('It is for your use only: please do not forward this email or the link.');
    expect(html).toContain('Best wishes,<br/><strong>Layla Haddad</strong><br/>Gulf Talent Partners');
    expect(text).toContain('Best wishes,\nLayla Haddad\nGulf Talent Partners');
    expect(text.endsWith('\n\nPowered by Credalent')).toBe(true);
  });

  it.each([
    ['#FFDA33', '#000000'],
    ['#7A2A5E', '#FFFFFF'],
  ])("the agency's colour %s heads the email with the role title in readable %s", async (brandColor, fg) => {
    const branding = { name: 'Gulf Talent Partners', accent: 'teal' as const, brandColor, logoUrl: null };
    const { html } = await renderEmail('pack-shared', data, { ...ctx, branding });
    expect(html).toMatch(new RegExp(`background-color:${brandColor};color:${fg}`));
    expect(html).toMatch(new RegExp(`<h1 class="e-h1" style="[^"]*color:${fg}">Senior AI Engineer</h1>`));
    expect(html).toContain(`style="background-color:${brandColor};border-radius:8px"`);
  });

  it('a blocked logo leaves the initials on a white tile, then the agency name', async () => {
    const logoUrl = 'https://credalent.example/l/logo/c2lnbmVk';
    const branding = { name: 'Gulf Talent Partners', accent: 'teal' as const, brandColor: '#7A2A5E', logoUrl };
    const { html } = await renderEmail('pack-shared', data, { ...ctx, branding });
    expect(html).toMatch(/background-color:#FFFFFF;border-radius:8px"><img class="e-logo" src="[^"]+" alt="GT"/);
    expect(html).toMatch(/>Gulf Talent Partners<\/td>/);
  });

  // SAFETY: mutation check: appended ' Sara Al Qahtani' to the template's greeting -> "carries no candidate" failed
  it('carries no candidate: the subject, HTML and text hold the job and counts only, and the data takes nothing more', async () => {
    const cast = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori', '412 of 460', 'of 100'];
    const { subject, html, text } = await renderEmail('pack-shared', { ...data, recipientName: 'Huda Client' }, ctx);
    for (const name of cast) for (const body of [subject, html, text]) expect(body).not.toContain(name);
    expect(packSharedData.safeParse({ ...data, candidates: ['Sara Al Qahtani'] }).success).toBe(false);
  });

  it('refuses a link that is not http(s) and a pack with no candidate', () => {
    expect(packSharedData.safeParse({ ...data, link: 'javascript:alert(1)' }).success).toBe(false);
    expect(packSharedData.safeParse({ ...data, count: 0 }).success).toBe(false);
  });
});

// AIV-P1-268: the one automatic reminder. No artboard: it follows ELayout and EPack, the highlighter on the date.
describe('pack-reminder template', () => {
  it('names the job and the workspace, never a candidate, and marks the answer-by day as what to do', async () => {
    const { subject, text, html } = await renderEmail('pack-reminder', { ...data, answerBy: '2026-12-08' }, ctx);
    expect(subject).toBe('A reminder: your answer on the shortlist for Senior AI Engineer');
    expect(text).toContain('*Answer by Tue 8 Dec.* The recruiter books the interviews you choose.');
    expect(text).toContain('Layla Haddad at Gulf Talent Partners asked for your answer on the shortlist for Senior AI');
    expect(html).toContain('Answer by Tue 8 Dec.');
  });
});
