// @vitest-environment jsdom
import { IntlProvider } from '@credalent/i18n/react';
import { intlConfig } from '@credalent/i18n';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ApplyModel } from '../domain/apply.ts';
import { NO_DETAILS } from '../domain/practicalDetails.ts';
import { ApplyForm, ApplySent } from './ApplyForm.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const model = (patch: Partial<ApplyModel> = {}): ApplyModel => ({
  phase: 'editing',
  values: { fullName: '', location: '', workLinks: ['', ''], consent: false },
  errors: {},
  details: NO_DETAILS,
  detailsErrors: {},
  onDetails: vi.fn(),
  failure: null,
  upload: { phase: 'idle' },
  file: null,
  accept: '.pdf,.docx',
  onChange: vi.fn(),
  onLink: vi.fn(),
  onConsent: vi.fn(),
  onFile: vi.fn(),
  onRemoveFile: vi.fn(),
  onSend: vi.fn(),
  sentWithoutLinks: false,
  ...patch,
});
const competencies = [
  { name: 'LLM systems in production', candidateEvidence: 'An assistant or RAG system you shipped, with real users' },
  { name: 'Retrieval and evaluation', candidateEvidence: null },
];
const show = (m: ApplyModel) =>
  render(
    <IntlProvider {...intl}>
      <ApplyForm
        title="Senior AI Engineer"
        slug="senior-ai-engineer-3f9a1c0b2d4e"
        competencies={competencies}
        email="sara.alqahtani@example.com"
        model={m}
      />
    </IntlProvider>,
  );

// AIV-P3-008: the form from its artboard. The send, upload and server rules are tested where they live.
describe('ApplyForm', () => {
  it('asks for a link to each of the two competencies, with the evidence expected, and shows no weight', () => {
    show(model());
    const work = within(screen.getByRole('region', { name: '3. Your work' }));
    expect(work.getByLabelText(/LLM systems in production/)).toBeDefined();
    expect(work.getByText('An assistant or RAG system you shipped, with real users')).toBeDefined();
    // AIV-P1-374: no candidate-facing text: worded from the name, in the second person.
    expect(work.getByText(/^A link to work you did on Retrieval and evaluation/)).toBeDefined();
    expect(work.getAllByRole('textbox')).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/weight|%/i);
  });

  it('shows no Plus rows while Plus cannot be bought', () => {
    show(model());
    // A Plus row would carry a price ("AED 49 a month"); the practical details' currency choice is not one.
    expect(document.body.textContent).not.toMatch(/Plus|AED \d/);
  });

  it('Scenario: Consent target: Send stays disabled until the box is ticked, with the reason shown, and clicking the text ticks it', async () => {
    const m = model();
    show(m);
    const reason = screen.getByText('Tick the box to agree before you send.');
    const send = screen.getByRole('button', { name: 'Send application' });
    expect(send.hasAttribute('disabled')).toBe(true);
    expect(send.getAttribute('aria-describedby')).toBe(reason.id);
    // AIV-P1-492: the consent line links the privacy notice, in a new tab so the form keeps what is filled in.
    const notice = screen.getByRole('link', { name: 'Read the privacy notice (opens in a new tab)' });
    expect([notice.getAttribute('href'), notice.getAttribute('target')]).toEqual(['/privacy', '_blank']);
    await userEvent.click(screen.getByText(/I agree that the hiring team/));
    expect(m.onConsent).toHaveBeenCalledWith(true);
    cleanup();
    show(model({ values: { fullName: 'Sara', location: '', workLinks: ['', ''], consent: true } }));
    expect(screen.queryByText('Tick the box to agree before you send.')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Send application' }));
  });

  it('Scenario: The candidate is told AI is used, with the privacy notice linked (AIV-P1-241)', () => {
    show(model());
    expect(
      screen.getByText(
        'Credalent uses AI to summarise evidence for the recruiter. A person makes every decision. Your recruiter may review this summary in ChatGPT or Claude.',
      ),
    ).toBeDefined();
    expect(screen.getByRole('link', { name: /privacy notice/ }).getAttribute('href')).toBe('/privacy');
  });

  it('Scenario: A link that is not a web address is named at the links', () => {
    show(
      model({
        values: { fullName: 'Sara', location: '', workLinks: ['javascript:alert(1)', ''], consent: true },
        errors: { workLinks: 'linkInvalid' },
      }),
    );
    expect(screen.getByLabelText(/LLM systems in production/).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter a web link, like https://example.com.')).toBeDefined();
  });

  it('Scenario: Optional fields are marked: the location and each work link say Optional, the name and email do not', () => {
    show(model());
    for (const name of [/Where you are based/, /LLM systems in production/, /Retrieval and evaluation/])
      expect(screen.getByLabelText(name).closest('div')?.textContent).toContain('Optional');
    for (const name of ['Full name', 'Email'])
      expect(screen.getByLabelText(name).closest('div')?.textContent).not.toContain('Optional');
  });

  it('Scenario: CV drop zone: a chosen CV shows its name, size and Remove; a refused one shows its words and no file', async () => {
    const m = model({ file: { name: 'cv-sample.pdf', size: 2_516_582 }, upload: { phase: 'done', fileId: 'f' } });
    show(m);
    expect(screen.getByText('cv-sample.pdf')).toBeDefined();
    expect(screen.getByText('2.4 MB')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Remove cv-sample.pdf' }));
    expect(m.onRemoveFile).toHaveBeenCalledOnce();
    cleanup();
    for (const [message, words] of [
      ['tooBig', 'This file is over 10 MB'],
      ['wrongType', 'Use a PDF, Word, JPG or PNG file'],
    ] as const) {
      show(model({ upload: { phase: 'error', message } }));
      expect(screen.getByText(words)).toBeDefined();
      expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
      cleanup();
    }
  });

  // SAFETY: mutation check: mapped 'notAccepted' to the generic files message -> this test failed (the generic files message showed)
  it('Scenario Outline: CV upload limits and the malware scan each have their words', () => {
    show(model({ upload: { phase: 'error', message: 'notAccepted' } }));
    expect(screen.getByText('This file could not be accepted. Upload a different copy.')).toBeDefined();
    cleanup();
    show(model({ upload: { phase: 'error', message: 'limits.cv' } }));
    expect(screen.getByText('PDF, Word, JPG or PNG, up to 10 MB.')).toBeDefined();
  });

  it('says at the picker, and to a screen reader on its button, that a signed-out upload has to be chosen again', () => {
    show(model({ upload: { phase: 'error', message: 'signedOut' } }));
    const message = screen.getByText('Your CV was not uploaded. Choose it again after you sign in.');
    expect(
      screen.getByRole('button', { name: 'Choose a file' }).getAttribute('aria-describedby')?.split(' '),
    ).toContain(message.id);
  });

  it('holds Send while the CV is uploading or being checked, so the CV is not left out of the send', () => {
    show(model({ upload: { phase: 'checking' } }));
    expect(screen.getByRole('button', { name: 'Send application' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Checking the file…')).toBeDefined();
  });

  it("shows the account's verified email read-only, and offers no account", () => {
    show(model());
    const email = screen.getByLabelText<HTMLInputElement>('Email');
    expect([email.value, email.readOnly]).toEqual(['sara.alqahtani@example.com', true]);
    expect(screen.queryByText(/New here|free account/)).toBeNull();
  });

  it.each([
    ['accountNeeded', 'You are signed out. Sign in, then come back to this tab and try again.'],
    [
      'accountChanged',
      'You are now signed in with a different account. Sign in as sara.alqahtani@example.com, then come back to this tab and try again.',
    ],
  ] as const)('%s: says so, with a sign-in for this job in a new tab, so the form stays', (failure, words) => {
    show(model({ failure }));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(`${words} Sign in (opens in a new tab)`);
    const link = within(alert).getByRole('link', { name: 'Sign in (opens in a new tab)' });
    expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual([
      '/candidates/sign-in?next=%2Fjobs%2Fsenior-ai-engineer-3f9a1c0b2d4e%2Fapply',
      '_blank',
    ]);
  });

  it('shows the already-applied refusal as an alert and keeps the form', () => {
    show(model({ failure: 'alreadyApplied' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'You have already applied. Add work to your application from My applications.',
    );
    expect(screen.getByRole('button', { name: 'Send application' })).toBeDefined();
  });

  it('AIV-P3-017: a form sent after the close day says so, with the day, and that nothing was sent', () => {
    show(model({ failure: { closedOn: '2026-12-31' } }));
    expect(screen.getByRole('alert').textContent).toBe(
      'Applications for this job closed on 31 December 2026. Your application was not sent.',
    );
  });
});

const sent = (withoutLinks: boolean) =>
  render(
    <IntlProvider {...intl}>
      <ApplySent
        title="Senior AI Engineer"
        slug="senior-ai-engineer-3f9a1c0b2d4e"
        competencyCount={6}
        withoutLinks={withoutLinks}
      />
    </IntlProvider>,
  );

describe('ApplySent', () => {
  it('says the application was sent and where to follow it, under the page heading', () => {
    sent(false);
    expect(screen.getByRole('heading', { level: 1, name: 'Apply for Senior AI Engineer' })).toBeDefined();
    expect(screen.getByRole('status').textContent).toBe('Application sent for Senior AI Engineer.');
    expect(screen.getByRole('link', { name: 'Go to My applications' }).getAttribute('href')).toBe('/candidates/me');
    expect(screen.queryByText(/no links to your work/)).toBeNull();
  });

  it('Scenario: Evidence is optional: with no work links it says evidence can be added later', () => {
    sent(true);
    expect(
      screen.getByText('You sent no links to your work. You can add evidence later, and the recruiter may ask for it.'),
    ).toBeDefined();
  });
});

// AIV-P2-163: "Practical details (optional)" on the apply page.
describe('ApplyForm: practical details', () => {
  it('every field optional, saying why it is asked and that it never changes how her work is scored', () => {
    show(model());
    const details = within(screen.getByRole('region', { name: /4\. Practical details/ }));
    expect(details.getByText(/never change how your work is scored/)).toBeDefined();
    expect(details.getByLabelText('Notice period, in days')).toBeDefined();
    expect(details.getByText('So the team can plan a start date. 0 means you can start now.')).toBeDefined();
    // Its own location field, apart from "Where you are based" in "About you".
    expect(details.getByLabelText('Where you would work from')).toBeDefined();
    expect(details.queryByLabelText('Where you are based')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\b(?:nationality|gender|marital|photo)\b/i);
  });

  it('a refused detail shows its rule at its field, never what was typed', () => {
    show(
      model({
        details: { ...NO_DETAILS, noticeDays: '200' },
        detailsErrors: { noticeDays: 'applicationFacts.notice.range' },
      }),
    );
    const field = screen.getByLabelText('Notice period, in days');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter a notice period from 0 to 180 days.')).toBeDefined();
  });
});
