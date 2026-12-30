import { describe, expect, it } from 'vitest';
import { interviewInvitationData, type InterviewInvitationData, type Sender } from '../../domain/email.ts';
import { renderText } from '../../application/emails.ts';
import { renderEmail } from './render.ts';

// AIV-P2-090: the interview invitation against the Message artboard's Round 2 draft. Synthetic cast (personas.md).

const sender: Sender = {
  name: 'Ayesha Perera',
  shortName: 'Ayesha',
  email: 'ayesha.perera@example.com',
  workspace: 'Meridian Talent',
};
const data: InterviewInvitationData = {
  jobTitle: 'Senior AI Engineer',
  firstName: 'Sara',
  round: 2,
  roundName: 'Round 2, evidence defence',
  interviewer: 'Hassan Barakat',
  scheduledAt: new Date('2026-12-03T07:00:00Z'),
  competencies: ['Retrieval and evaluation', 'Cost and reliability'],
  interviewUrl: 'https://credalent.example/i/c3ludGhldGljLWxpbmstdG9rZW4',
  meetingTool: 'teams',
  deleteUrl: 'https://credalent.example/l/delete/c2lnbmVkLXRva2Vu',
};
const ctx = {
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender,
};

describe('interview-invitation template', () => {
  it('has the subject with the job only, and no name in it', async () => {
    const { subject } = await renderEmail('interview-invitation', data, ctx);
    expect(subject).toBe('An update on your application: Senior AI Engineer');
  });

  it('renders the plain text: round, with, when in Gulf time from the stored UTC time, length, reply line', async () => {
    const { text } = await renderEmail('interview-invitation', data, ctx);
    await expect(text).toMatchFileSnapshot('__snapshots__/interview-invitation.txt');
    expect(text).toContain('When: Thursday 3 December 2026, 11:00 Gulf time');
    expect(text).toContain('Length: About 45 minutes');
    expect(text).toContain('*Reply to this email* if this time does not suit you.');
    expect(text).toContain('Ask us to delete your data: https://credalent.example/l/delete/c2lnbmVkLXRva2Vu');
    expect(text).not.toMatch(/choose a time/i);
    expect(text).toContain('Open your interview page:\nhttps://credalent.example/i/c3ludGhldGljLWxpbmstdG9rZW4');
  });

  // AIV-P1-199: the invitation names the call and links the interview page, and holds no meeting link.
  it.each([
    ['teams', 'Your interview is a Microsoft Teams call. You can join from your browser. No Teams account is needed.'],
    ['meet', 'Your interview is a Google Meet call. You can join from your browser.'],
    ['zoom', 'Your interview is a Zoom call. You can join from your browser.'],
  ] as const)('says the call is %s, and has no meeting link', async (meetingTool, line) => {
    const { text, html } = await renderEmail('interview-invitation', { ...data, meetingTool }, ctx);
    expect(text).toContain(line);
    expect(html).toContain(line);
    expect(`${text}${html}`).not.toMatch(/teams\.microsoft|meet\.google|zoom\.us/);
  });

  it('says nothing of a call before the interview has a meeting link', async () => {
    const { text } = await renderEmail('interview-invitation', { ...data, meetingTool: null }, ctx);
    expect(text).not.toContain('Your interview is a');
    expect(text).toContain('Open your interview page:');
    // AIV-P1-774: nor a link to join a call that nobody set up.
    expect(text).toContain('Your interview page shows the time and a few guidelines.');
    expect(text).not.toMatch(/join the call|beside the call/);
    expect((await renderEmail('interview-invitation', data, ctx)).text).toContain('the link to join the call');
  });

  it('renders the HTML with the delete-data link, the reply highlighted and the interview page button', async () => {
    const { html } = await renderEmail('interview-invitation', data, ctx);
    expect(html).toContain('Through to Round 2');
    expect(html).toContain('Dear Sara,');
    expect(html).toContain('Hassan Barakat');
    expect(html).toContain('Expect questions on Retrieval and evaluation, Cost and reliability.');
    expect(html).toMatch(/<span class="e-hl"[^>]*>Reply to this email<\/span>/);
    expect(html).toContain('href="https://credalent.example/i/c3ludGhldGljLWxpbmstdG9rZW4"');
    expect(html).toContain('Open your interview page');
    expect(html).toContain('href="https://credalent.example/l/delete/c2lnbmVkLXRva2Vu"');
  });

  it('greets a person with no name yet without one, and requires the delete link', async () => {
    const { text } = await renderEmail('interview-invitation', { ...data, firstName: null }, ctx);
    expect(text).toContain('Hello,');
    const { deleteUrl: _, ...withoutLink } = data;
    expect(interviewInvitationData.safeParse(withoutLink).success).toBe(false);
  });
});

// AIV-P1-307: where Credalent sends no email, the recruiter copies this text, so it is the email's own plain text.
const render = (template: Parameters<typeof renderEmail>[0], d: Parameters<typeof renderEmail>[1], who: Sender) =>
  renderEmail(template, d, { ...ctx, sender: who });

describe('renderText for the interview invitation', () => {
  it('is the plain text of the email, with the page link and the delete-data link, and writes nothing', async () => {
    const copied = await renderText(render, 'interview-invitation', data, sender, 'Asia/Dubai');
    expect(copied).toBe((await renderEmail('interview-invitation', data, ctx)).text);
    expect(copied).toContain('Open your interview page:\nhttps://credalent.example/i/c3ludGhldGljLWxpbmstdG9rZW4');
    expect(copied).toContain('Ask us to delete your data: https://credalent.example/l/delete/c2lnbmVkLXRva2Vu');
  });

  it('refuses data the email would refuse, before rendering', async () => {
    await expect(
      renderText(render, 'interview-invitation', { ...data, interviewUrl: 'not a link' }, sender, 'Asia/Dubai'),
    ).rejects.toMatchObject({ code: 'invalid_data' });
    await expect(
      renderText(render, 'interview-invitation', data, { ...sender, email: 'nope' }, 'Asia/Dubai'),
    ).rejects.toMatchObject({
      code: 'invalid_address',
    });
  });
});
