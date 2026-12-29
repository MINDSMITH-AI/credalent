import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { credalentSender, type Sender, type TemplateData, type TemplateName } from '../../domain/email.ts';
import { accentColor, color } from './components.tsx';
import { renderEmail, type RenderContext } from './render.ts';

// AIV-P2-078: every built template, branded by the workspace that sends it (ELayout, EComponents artboards), and
// Credalent's own emails, which keep its logo. Synthetic cast: Layla Haddad at Gulf Talent Partners.

const layla: Sender = {
  name: 'Layla Haddad',
  shortName: 'Layla',
  email: 'layla.haddad@example.com',
  workspace: 'Gulf Talent Partners',
};
const link = 'https://credalent.example/l/9fK2xQ7mT4vB';
const deleteUrl = 'https://credalent.example/l/delete/9fK2xQ';
const at = new Date('2026-11-18T09:00:00.000Z');
const request = {
  jobTitle: 'Senior AI Engineer',
  message: 'Hi Sara,\n\nCould you share the evaluation set?',
  link,
  deleteUrl,
};
const shortlist = { jobTitle: 'Senior AI Engineer', count: 3, competencies: 6, expiresAt: at, link };

const DATA: { [T in TemplateName]: TemplateData[T] } = {
  'application-received': {
    jobTitle: 'Senior AI Engineer',
    descriptor: 'a Gulf fintech',
    competencies: 'six',
    receivedAt: at,
    link,
    deleteUrl,
  },
  'evidence-request': request,
  'evidence-request-reminder': { ...request, sentAt: at, last: false },
  'interview-invitation': {
    jobTitle: 'Senior AI Engineer',
    firstName: 'Sara',
    round: 1,
    roundName: null,
    interviewer: 'Hassan Barakat',
    scheduledAt: at,
    competencies: ['Evaluation design'],
    interviewUrl: link,
    meetingTool: 'teams',
    deleteUrl,
  },
  'interview-scheduled': {
    interviewId: '0190d4a2-0000-7000-8000-000000002078',
    jobTitle: 'Senior AI Engineer',
    round: 1,
    roundName: null,
    scheduledAt: at,
    bookedAt: at,
    link,
    sequence: 0,
  },
  'interview-times': {
    jobTitle: 'Senior AI Engineer',
    firstName: 'Sara',
    round: 1,
    roundName: null,
    times: [at],
    expiresAt: at,
    link,
    deleteUrl,
  },
  'job-invitation': {
    jobTitle: 'Senior AI Engineer',
    message: 'Hi Huda, a role has opened.',
    expiresAt: at,
    link,
    deleteUrl: link,
  },
  'interview-time-picked': { jobTitle: 'Senior AI Engineer', round: 1, scheduledAt: at, link },
  'scorecard-reminder': { jobTitle: 'Senior AI Engineer', round: 1, scheduledAt: at, competencies: 4, link },
  'scorecard-overdue': { jobTitle: 'Senior AI Engineer', round: 1, scheduledAt: at, link },
  'member-invitation': { role: 'recruiter', scope: null, expiresAt: at, link },
  'rubric-approval': {
    jobTitle: 'Senior AI Engineer',
    version: 1,
    link,
    competencies: [{ name: 'Evaluation design', weightPercent: 100, levelNeeded: 3 }],
    changes: null,
  },
  'rubric-approved': { jobTitle: 'Senior AI Engineer', version: 1, link, approvedAt: at },
  'rubric-returned': {
    jobTitle: 'Senior AI Engineer',
    version: 1,
    link,
    note: 'Keep Arabic desirable.',
    inForce: false,
  },
  'pack-shared': shortlist,
  'pack-reminder': { ...shortlist, answerBy: '2026-11-25' },
  'pack-results': {
    title: 'Interview results: Senior AI Engineer',
    recorded: 'Decisions recorded by Layla Haddad on 18 Nov 2026',
    people: [{ name: 'Sara Al Qahtani', decision: 'Advance to Round 2', scores: ['75 of 100'], sections: [] }],
    closing: ['A person made every decision here.'],
  },
  'client-responded': { jobTitle: 'Senior AI Engineer', client: 'Dune Logistics', link },
  'evidence-request-answered': { jobTitle: 'Senior AI Engineer', link },
  'workspace-approved': { link },
  'workspace-rejected': { reason: 'The company could not be confirmed.' },
  'link-code': { code: '042917', deleteUrl },
  'question-answered': { link },
  'plus-payment-failed': { link },
  'privacy-check': { link },
  'privacy-done': { link },
  invoice: {
    kind: 'invoice',
    number: 'CR-INV-2026-0142',
    against: null,
    customer: 'Gulf Talent Partners LLC',
    total: { amountMinor: 190_050, currency: 'AED' },
    creditedMinor: 0,
    dueOn: '2027-01-10',
    accountName: 'Credalent Example FZ-LLC',
    iban: 'AE070331234567890123456',
    pdf: 'JVBERi0=',
  },
  'support-access-request': { reason: 'Ticket 4418: email not delivered', link },
  'operator-invitation': { role: 'sales', lastDay: null, expiresAt: at, link },
  'operator-role-changed': { from: 'support', to: 'quality', link },
  'sign-in-help': { link: 'https://credalent.example/sign-in' },
  'owner-change': { person: 'Yara Rahman', applyAt: at, link },
  'owner-change-stopped': { link },
  'places-given': { from: 10, to: 12, link },
  'role-family-request': {
    name: 'Nadia Rahman',
    email: 'nadia.rahman@example.com',
    role: 'Actuarial analyst',
    note: null,
  },
  'deletion-code': { code: '048213' },
  'decision-advance': {
    jobTitle: 'Senior AI Engineer',
    firstName: 'Sara',
    subject: 'An update on your application: Senior AI Engineer',
    opening: 'Good news about your application for Senior AI Engineer.',
    round: 'Round 2',
    deleteUrl,
  },
  'decision-not-advanced': {
    jobTitle: 'Senior AI Engineer',
    firstName: 'Maria',
    subject: 'An update on your application: Senior AI Engineer',
    opening: 'Thank you for applying for Senior AI Engineer.',
    deleteUrl,
  },
  'recruiter-message': {
    jobTitle: 'Senior AI Engineer',
    firstName: 'Sara',
    subject: 'Interview dates have moved: Senior AI Engineer',
    body: 'Round 2 interviews have moved to the week of 1 December.',
    deleteUrl,
  },
  'listing-moderated': {
    decision: 'fix_asked',
    jobTitle: 'Warehouse Supervisor',
    message: 'Please take out the photo request.',
    reason: 'A photo is not evidence of ability to do the job.',
  },
  'needs-you': { what: ['proof_answered', 'scorecard_due'], link },
  'operator-waiting': { counts: [{ what: 'approval', count: 1 }], failed: [], link },
  'operator-summary': { counts: [{ what: 'listing', count: 2 }], failed: ['skills'], link },
};
const CREDALENT_OWN: TemplateName[] = [
  'operator-waiting',
  'operator-summary',
  'needs-you',
  'application-received',
  'workspace-approved',
  'workspace-rejected',
  'link-code',
  'role-family-request',
  'listing-moderated',
  'question-answered',
  'plus-payment-failed',
  'privacy-check',
  'privacy-done',
  'support-access-request',
  'operator-invitation',
  'operator-role-changed',
  'invoice',
  'sign-in-help',
  'owner-change',
  'owner-change-stopped',
  'places-given',
];
const BRANDED = (Object.keys(DATA) as TemplateName[]).filter((t) => !CREDALENT_OWN.includes(t));
// Credalent's own emails are sent as Credalent (the receipt names only a descriptor; an operator decides a workspace).
const senderOf = (template: TemplateName) =>
  template === 'application-received' ? credalentSender('a Gulf fintech') : layla;

const LOGO = 'https://credalent.example/l/logo/c2lnbmVk';
const ctx = (template: TemplateName, branding?: RenderContext['branding']): RenderContext => ({
  locale: 'en',
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender: senderOf(template),
  ...(branding && { branding }),
});
const render = <T extends TemplateName>(template: T, branding?: RenderContext['branding']) =>
  renderEmail(template, DATA[template], ctx(template, branding));

describe('Workspace branding on every email (AIV-P2-078)', () => {
  it.each(BRANDED)(
    '%s: a workspace with a logo and Deep teal brands the header, button and footer',
    async (template) => {
      const { html, text } = await render(template, { name: 'Gulf Talent Partners', accent: 'teal', logoUrl: LOGO });
      const teal = accentColor.light.teal;
      // The accent strip, then the logo, its alt text the initials (shown on its white tile when images are blocked;
      // the name follows), and the name.
      expect(html).toContain(
        `<td class="e-accent" height="4" style="height:4px;line-height:4px;font-size:0;background-color:${teal}">`,
      );
      expect(html).toMatch(new RegExp(`<img class="e-logo" src="${LOGO}" alt="GT"`));
      expect(html).toMatch(/font-weight:700;color:#142343">Gulf Talent Partners<\/td>/);
      expect(html).not.toContain('alt="Credalent"');
      // The button, where the email has one, on the accent; its dark shade in the dark block.
      if (html.includes('class="e-button"'))
        expect(html).toContain(`class="e-button" align="center" style="background-color:${teal};border-radius:8px"`);
      expect(html).toContain(`.e-accent,.e-button{background-color:${accentColor.dark.teal}!important`);
      // "Powered by Credalent" last, in HTML and plain text.
      expect(html).toMatch(/Powered by Credalent<\/td><\/tr><\/tbody><\/table><\/td><\/tr><\/tbody><\/table>/);
      expect(text.endsWith('\n\nPowered by Credalent')).toBe(true);
    },
  );

  it.each(BRANDED)(
    '%s: a workspace with no logo shows the initials tile "GT" with the same alt text',
    async (template) => {
      const { html } = await render(template, { name: 'Gulf Talent Partners', accent: 'teal', logoUrl: null });
      expect(html).toContain(
        `<td class="e-accent" role="img" aria-label="Gulf Talent Partners logo" width="32" height="32" align="center"`,
      );
      expect(html).toMatch(/color:#FFFFFF">GT<\/td>/);
      expect(html).not.toContain('class="e-logo"');
    },
  );

  it.each(CREDALENT_OWN)(
    "%s: Credalent's own email keeps the Credalent logo and no workspace branding",
    async (template) => {
      const { html, text } = await render(template, { name: 'Gulf Talent Partners', accent: 'teal', logoUrl: LOGO });
      expect(html).toContain('src="https://credalent.example/brand/credalent-mark.png" alt="Credalent"');
      expect(html).not.toContain(LOGO);
      expect(html).not.toContain('class="e-accent"');
      expect(html).not.toContain(accentColor.light.teal);
      expect(html).not.toContain('Powered by Credalent');
      expect(text).not.toContain('Powered by Credalent');
    },
  );

  it('the evidence request: plain text starts with who sent it and ends with "Powered by Credalent"', async () => {
    const { subject, text } = await render('evidence-request', {
      name: 'Gulf Talent Partners',
      accent: 'teal',
      logoUrl: LOGO,
    });
    expect(text.split('\n')[0]).toBe('Sent by Layla Haddad at Gulf Talent Partners through Credalent');
    expect(text.split('\n').at(-1)).toBe('Powered by Credalent');
    // The subject carries the job only, never the candidate (AGENTS.md 1.2).
    expect(subject).toBe('A request about your application: Senior AI Engineer');
  });

  it('nothing read (the copied text) draws the ink accent and the initials', async () => {
    const { html } = await render('member-invitation');
    expect(html).toContain(`role="img" aria-label="Gulf Talent Partners logo"`);
    expect(html).toContain(`background-color:${accentColor.light.ink};border-radius:8px"`);
  });

  it("the header's name, alt text and initials are the name read with the branding, not the sender's label", async () => {
    const { html } = await render('rubric-approval', { name: 'Oasis Talent', accent: 'amber', logoUrl: null });
    expect(html).toContain('aria-label="Oasis Talent logo"');
    expect(html).toMatch(/color:#FFFFFF">OT<\/td>/);
    expect(html).toMatch(/font-weight:700;color:#142343">Oasis Talent<\/td>/);
  });
});

// WCAG 2.2 contrast ratio, as packages/tokens/src/accents.test.ts computes it.
const luminance = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const tokens = JSON.parse(
  readFileSync(new URL('../../../../../packages/tokens/src/tokens.json', import.meta.url), 'utf8'),
) as { color: Record<'light' | 'dark', Record<string, string>> };

describe("An agency's own brand colour (ADR-016 point 8)", () => {
  it.each([
    ['#FFDA33', '#000000'],
    ['#7A2A5E', '#FFFFFF'],
  ])('%s: a full-width header and the button in the colour, text %s, kept in dark mode', async (brandColor, fg) => {
    const { html, text } = await render('pack-shared', {
      name: 'Harbour Talent',
      accent: 'ink',
      brandColor,
      logoUrl: null,
    });
    expect(html).toContain(`padding:28px 32px 28px;text-align:left;background-color:${brandColor};color:${fg}`);
    expect(html).toContain(`style="background-color:${brandColor};border-radius:8px"`);
    expect(html).toContain(`color:${fg};text-decoration:none`);
    // The colour is an agency's: dark mode does not recolour it, and the accent strip is gone.
    expect(html).not.toContain('.e-accent,.e-button{');
    expect(html).not.toContain('class="e-accent" height="4"');
    expect(text.endsWith('\n\nPowered by Credalent')).toBe(true);
  });

  // AIV-P1-551: the other emails a recruiter sends go through the same layout, so they wear the same band.
  it.each(['evidence-request', 'recruiter-message', 'pack-results'] as const)(
    '%s: the same branded header band, and its button where it has one',
    async (template) => {
      const { html } = await render(template, {
        name: 'Harbour Talent',
        accent: 'ink',
        brandColor: '#7A2A5E',
        logoUrl: null,
      });
      expect(html).toContain('background-color:#7A2A5E;color:#FFFFFF');
      if (html.includes('text-decoration:none;border-radius:8px'))
        expect(html).toContain('style="background-color:#7A2A5E;border-radius:8px"');
    },
  );

  it("Credalent's own email ignores a brand colour", async () => {
    const own = [...CREDALENT_OWN][0] as TemplateName;
    const { html } = await render(own, { name: 'Harbour Talent', accent: 'ink', brandColor: '#FFDA33', logoUrl: LOGO });
    expect(html).not.toContain('#FFDA33');
  });
});

describe('The email accents (ADR-016 point 1)', () => {
  for (const theme of ['light', 'dark'] as const) {
    it.each(Object.keys(accentColor.light) as (keyof typeof accentColor.light)[])(
      `${theme}: %s is its Case file token, and the button and tile text on it reach 4.5:1`,
      (accent) => {
        expect(accentColor[theme][accent]).toBe(tokens.color[theme][`accent-${accent}`]);
        expect(color[theme].onAccent).toBe(tokens.color[theme]['on-accent']);
        expect(contrast(color[theme].onAccent, accentColor[theme][accent])).toBeGreaterThanOrEqual(4.5);
      },
    );
    it(`${theme}: the header and footer text pairs reach 4.5:1`, () => {
      const c = color[theme];
      for (const [fg, bg] of [
        [c.text, c.card],
        [c.textMuted, c.card],
        [c.textMuted, c.bg],
      ] as const)
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

// AIV-P1-530: mail clients need literal colours, and a module may not import @credalent/tokens (AGENTS.md 9.4), so
// every one of the email's colours is held to its token here.
// SAFETY: mutation check: light text #142343 -> #000000 -> "light: every email colour is its token" failed
describe('email colours are the tokens', () => {
  const tokenOf: Record<keyof typeof color.light, string> = {
    bg: 'bg',
    card: 'surface',
    text: 'text',
    textMuted: 'text-2',
    border: 'border',
    logoBorder: 'border-strong',
    subtle: 'surface-subtle',
    onAccent: 'on-accent',
    highlight: 'hl',
    onHighlight: 'hl-text',
    ok: 'ok-text',
    warn: 'warn-text',
  };
  it.each(['light', 'dark'] as const)('%s: every email colour is its token', (theme) => {
    for (const [name, token] of Object.entries(tokenOf))
      expect(color[theme][name as keyof typeof color.light], name).toBe(tokens.color[theme][token]);
  });
});
