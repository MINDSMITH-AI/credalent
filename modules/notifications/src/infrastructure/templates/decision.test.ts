import { describe, expect, it } from 'vitest';
import { renderText } from '../../application/emails.ts';
import {
  decisionAdvanceData,
  type DecisionAdvanceData,
  type DecisionNotAdvancedData,
  type Sender,
} from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P2-073: the decision emails against the EForward and EClosed artboards, without the parts the ticket leaves out.
// Synthetic cast (personas.md).

const sender: Sender = {
  name: 'Ayesha Perera',
  shortName: 'Ayesha',
  email: 'ayesha.perera@example.com',
  workspace: 'Meridian Talent',
};
const ctx = {
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender,
};
const subject = 'An update on your application: Senior AI Engineer';
const deleteUrl = 'https://credalent.example/l/delete/c2lnbmVkLXRva2Vu';
const sara: DecisionAdvanceData = {
  jobTitle: 'Senior AI Engineer',
  firstName: 'Sara',
  subject,
  opening:
    'Good news about your application for Senior AI Engineer. The hiring team would like to meet you in Round 2, evidence defence.',
  round: 'Round 2, evidence defence',
  deleteUrl,
};
const maria: DecisionNotAdvancedData = {
  jobTitle: 'Senior AI Engineer',
  firstName: 'Maria',
  subject,
  opening:
    'Thank you for applying for Senior AI Engineer. The hiring team has decided not to take your application further for this job.',
  deleteUrl,
};
// What the decision rested on never reaches the email: none of these words is in either template's copy.
const NOT_IN_EMAIL = /score|rank|competenc|evidence detail|reason|hiring owner|feedback|\b\d+ of 100\b/i;

describe('decision-advance template', () => {
  it('says the decision and the next step, in plain text matching EForward', async () => {
    const { subject: sent, text } = await renderEmail('decision-advance', sara, ctx);
    expect(sent).toBe(subject);
    await expect(text).toMatchFileSnapshot('__snapshots__/decision-advance.txt');
    expect(text).toContain('Through to Round 2, evidence defence · Senior AI Engineer');
    expect(text).toContain('YOU ARE THROUGH TO ROUND 2, EVIDENCE DEFENCE');
    expect(text).toContain('Dear Sara,');
    expect(text).toContain('Ayesha will write to you to arrange the interview.');
    expect(text).toContain(`Ask us to delete your data: ${deleteUrl}`);
    expect(text.replace(sara.opening, '')).not.toMatch(NOT_IN_EMAIL);
  });

  it('renders the HTML with the status, the greeting and the delete-data link, and nothing highlighted', async () => {
    const { html } = await renderEmail('decision-advance', sara, ctx);
    await expect(html).toMatchFileSnapshot('__snapshots__/decision-advance.html.snap');
    expect(html).toContain('You are through to Round 2, evidence defence');
    expect(html).toContain('Dear Sara,');
    expect(html).toContain(`href="${deleteUrl}"`);
    // Nothing is asked of the candidate, so nothing carries the highlighter (DESIGN.md).
    expect(html).not.toContain('class="e-hl"');
  });

  it('greets a person with no name yet without one, and requires the delete-data link and the round', async () => {
    const { text } = await renderEmail('decision-advance', { ...sara, firstName: null }, ctx);
    expect(text).toContain('Hello,');
    const { deleteUrl: _, ...withoutLink } = sara;
    expect(decisionAdvanceData.safeParse(withoutLink).success).toBe(false);
    expect(decisionAdvanceData.safeParse({ ...sara, round: '' }).success).toBe(false);
  });
});

describe('decision-not-advanced template', () => {
  it('says the decision and thanks the person, in plain text matching EClosed without the feedback', async () => {
    const { subject: sent, text } = await renderEmail('decision-not-advanced', maria, ctx);
    expect(sent).toBe(subject);
    await expect(text).toMatchFileSnapshot('__snapshots__/decision-not-advanced.txt');
    expect(text).toContain('Not taken forward · Senior AI Engineer');
    expect(text).toContain('YOUR APPLICATION IS NOT GOING FURTHER FOR THIS JOB');
    expect(text).toContain('Dear Maria,');
    expect(text).toContain('Thank you for the work you shared');
    expect(text).toContain(`Ask us to delete your data: ${deleteUrl}`);
    expect(text.replace(maria.opening, '')).not.toMatch(NOT_IN_EMAIL);
  });

  it('renders the HTML with the status in ink and the delete-data link', async () => {
    const { html } = await renderEmail('decision-not-advanced', maria, ctx);
    await expect(html).toMatchFileSnapshot('__snapshots__/decision-not-advanced.html.snap');
    expect(html).toContain('Your application is not going further for this job');
    expect(html).toContain(`href="${deleteUrl}"`);
    expect(html).not.toContain('class="e-hl"');
  });
});

// AIV-P1-307: where Credalent sends no email, "Copy email" gives this text, so it is the email's own plain text.
const render = (template: Parameters<typeof renderEmail>[0], d: Parameters<typeof renderEmail>[1], who: Sender) =>
  renderEmail(template, d, { ...ctx, sender: who });

describe('renderText for the decision emails', () => {
  it.each([
    ['decision-advance', sara],
    ['decision-not-advanced', maria],
  ] as const)('"Copy email" of %s is the plain text of the email', async (template, data) => {
    expect(await renderText(render, template, data, sender, 'Asia/Dubai')).toBe(
      (await renderEmail(template, data, ctx)).text,
    );
  });
});
