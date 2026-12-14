// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PublicationView, PublishView } from '../domain/rubric.ts';
import { RubricPublish } from './RubricPublish.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const publication = (more: Partial<PublicationView> = {}): PublicationView => ({
  published: false,
  approved: true,
  slug: null,
  links: null,
  descriptor: null,
  competencies: 6,
  applicationsOpenOn: '',
  applicationsCloseOn: '',
  applications: null,
  ...more,
});
const controller = (more: Partial<PublishView> = {}): PublishView => ({
  previewing: false,
  descriptor: '',
  pending: false,
  status: 'idle',
  days: { applicationsOpenOn: '', applicationsCloseOn: '' },
  onDay: vi.fn(),
  onPreview: vi.fn(),
  onCancel: vi.fn(),
  onDescriptor: vi.fn(),
  onPublish: vi.fn(async () => undefined),
  onUnpublish: vi.fn(),
  returnFocus: false,
  ...more,
});
const show = (p: PublicationView, c: PublishView) =>
  render(
    <IntlProvider {...intl}>
      <RubricPublish publication={p} publish={c} copyLink={{ state: null, copy: async () => undefined }} />
    </IntlProvider>,
  );

describe('Feature: Publish a job on the candidate site (AIV-P1-015)', () => {
  it('not published: says who can apply, and "Publish this job" opens the preview', async () => {
    const c = controller();
    show(publication(), c);
    expect(screen.getByText(/^Not published\. Only candidates you add can apply\./)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Publish this job' }));
    expect(c.onPreview).toHaveBeenCalledOnce();
  });

  it('Scenario: Preview before publishing: what is shown and what is hidden', () => {
    show(publication(), controller({ previewing: true, descriptor: 'A BNPL fintech' }));
    expect(screen.getByRole('heading', { name: 'Preview: what candidates will see' })).toBeTruthy();
    expect(
      screen.getByText('Shown: title, location, pay band, the six competencies and the level each needs.'),
    ).toBeTruthy();
    // AIV-P1-374: the description reaches the candidate site, so the preview says so.
    expect(screen.getByText(/^Also shown: the job description, as “About the job”/)).toBeTruthy();
    expect(screen.getByText('Hidden: weights, the client’s name, other candidates and all scores.')).toBeTruthy();
    expect(screen.getByText('Applications arrive in your Inbox.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publish' }).hasAttribute('disabled')).toBe(false);
  });

  it('Publish needs how candidates see the employer', () => {
    show(publication(), controller({ previewing: true, descriptor: '  ' }));
    expect(screen.getByRole('button', { name: 'Publish' }).hasAttribute('disabled')).toBe(true);
  });

  it('Scenario: A job without an approved scoring guide cannot be published', () => {
    show(publication({ approved: false }), controller());
    const button = screen.getByRole('button', { name: 'Publish this job' });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('Publish after the scoring guide is approved.')).toBeTruthy();
  });

  it('published: live, with "View public listing" and "Unpublish"', async () => {
    const c = controller();
    show(publication({ published: true, slug: 'senior-ai-engineer-a1b2' }), c);
    expect(screen.getByText('Live on the candidate site. New applications arrive in your Inbox.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View public listing' }).getAttribute('href')).toBe(
      '/jobs/senior-ai-engineer-a1b2',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
    expect(c.onUnpublish).toHaveBeenCalledOnce();
  });

  // AIV-P3-017.
  it('the preview sets when applications open and close; a refused close day says why', async () => {
    const c = controller({
      previewing: true,
      descriptor: 'A BNPL fintech',
      days: { applicationsOpenOn: '2026-12-14', applicationsCloseOn: '' },
    });
    show(publication(), c);
    expect((screen.getByLabelText('Applications open') as HTMLInputElement).value).toBe('2026-12-14');
    await userEvent.type(screen.getByLabelText('Applications close'), '2026-12-31');
    expect(c.onDay).toHaveBeenLastCalledWith('applicationsCloseOn', '2026-12-31');
    cleanup();
    for (const [status, words] of [
      ['closePast', 'Choose a closing day that is today or later.'],
      ['daysOrder', 'The closing day cannot be before the opening day.'],
    ] as const) {
      const refused = controller({
        previewing: true,
        descriptor: 'A BNPL fintech',
        status,
        onPublish: vi.fn(async () => Promise.reject(new Error(status))),
      });
      show(publication(), refused);
      await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
      expect((await screen.findByRole('alert')).textContent).toContain(words);
      const close = screen.getByLabelText('Applications close');
      expect(close.getAttribute('aria-invalid')).toBe('true');
      const described = (close.getAttribute('aria-describedby') ?? '').split(' ');
      expect(described.map((id) => document.getElementById(id)?.textContent)).toContain(words);
      cleanup();
    }
  });

  it('published: the card says when applications close, with an icon and a word', () => {
    show(publication({ published: true, applications: { state: 'open', day: '2026-12-31' } }), controller());
    expect(screen.getByText('Applications close 31 December 2026')).toBeTruthy();
    cleanup();
    show(publication({ published: true, applications: { state: 'closed', day: '2026-12-31' } }), controller());
    expect(screen.getByText('Applications closed')).toBeTruthy();
  });

  it('Scenario: Nothing links into the closed candidate site (AIV-P2-094): published with no slug, no listing link', () => {
    show(publication({ published: true, slug: null }), controller());
    expect(screen.queryByRole('link', { name: 'View public listing' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Unpublish' })).toBeTruthy();
  });
});
