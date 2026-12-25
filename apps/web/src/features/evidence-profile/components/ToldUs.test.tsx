// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ToldUsRow, ToldUsView } from '../domain/toldUs.ts';
import { ToldUs } from './ToldUs.tsx';

// AIV-P2-163: "You told us", never part of the score. Synthetic cast only (personas.md): Sara Al Qahtani.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const row = (over: Partial<ToldUsRow>): ToldUsRow => ({
  id: crypto.randomUUID(),
  label: 'Which Gulf Arabic dialects have you evaluated?',
  type: 'short_text',
  answer: { kind: 'text', text: 'Gulf and Levantine' },
  competency: null,
  workText: null,
  aiUse: null,
  href: null,
  review: null,
  toReview: null,
  ...over,
});
const show = (view: ToldUsView | 'failed') =>
  render(
    <IntlProvider {...intl}>
      <ToldUs view={view} retryHref="/app/candidates/c?job=j" />
    </IntlProvider>,
  );
const SENT = new Date('2026-12-20T09:00:00.000Z');

describe('ToldUs', () => {
  it('says the answers are not checked and never scored, and lists each question with its answer', () => {
    show({
      sentAt: SENT,
      answered: true,
      rows: [
        row({}),
        row({ label: 'Can you start in January?', type: 'yes_no', answer: { kind: 'yesNo', yes: true } }),
        row({ label: 'Eval report', type: 'file', answer: { kind: 'file' }, href: '/api/files/f1/link' }),
      ],
    });
    expect(screen.getByRole('heading', { level: 2, name: 'You told us' })).toBeTruthy();
    expect(screen.getByText('Not checked by Credalent, never part of the score backed by evidence.')).toBeTruthy();
    expect(screen.getByText('Gulf and Levantine')).toBeTruthy();
    expect(screen.getByText('Yes')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Inspect/ }).getAttribute('href')).toBe('/api/files/f1/link');
  });

  // No end-to-end test opens this block: axe runs here (contrast is the browser's, checked by the gallery's e2e).
  it('passes axe', async () => {
    const { container } = show({
      sentAt: SENT,
      answered: true,
      rows: [
        row({}),
        row({
          type: 'work_sample',
          answer: { kind: 'workSample' },
          workText: 'Ten cases.',
          competency: 'LLM evaluation',
        }),
        row({ type: 'file', answer: { kind: 'file' }, href: '/api/files/f1/link' }),
      ],
    });
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('a work sample waits for review, and "I cannot do this" reads as a gap, never a reason to reject', () => {
    show({
      sentAt: SENT,
      answered: true,
      rows: [
        row({ label: 'Design an eval', type: 'work_sample', answer: { kind: 'workSample' }, workText: 'Ten cases.' }),
        row({
          label: 'Another sample',
          type: 'work_sample',
          answer: { kind: 'declined' },
          competency: 'LLM evaluation',
        }),
      ],
    });
    expect(screen.getByText('Work sample · Waiting for review')).toBeTruthy();
    // The scenario: the work sample's competency listed as a gap to close, never a reason not to take her forward.
    expect(
      screen.getByText('I cannot do this: LLM evaluation is a gap to close, never a reason not to take them forward'),
    ).toBeTruthy();
    expect(screen.getByText('Work sample for LLM evaluation')).toBeTruthy();
  });

  // SAFETY: a member who may not open raw files gets no href from the module, so no Inspect link shows.
  it('with no way to the raw file, the row says "A file" and offers nothing to open', () => {
    show({ sentAt: SENT, answered: true, rows: [row({ type: 'file', answer: { kind: 'file' }, href: null })] });
    expect(screen.getByText('A file')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Inspect/ })).toBeNull();
  });

  it('waits for an answer, and a failed read offers Try again', () => {
    show({ sentAt: SENT, answered: false, rows: [row({})] });
    expect(screen.getByText(/Waiting for an answer, sent/)).toBeTruthy();
    cleanup();
    show('failed');
    expect(screen.getByRole('link', { name: 'Try again' })).toBeTruthy();
  });
});

describe('"Review work sample" (AIV-P2-114)', () => {
  it('offers the scorecard ratings, the level needed and the AI note, and posts to the review action', async () => {
    const review = vi.fn(async () => ({ status: 'quote' as const }));
    const work = row({
      id: 'q1',
      answer: { kind: 'workSample' },
      workText: 'I ranked the refund request first.',
      toReview: { levelNeeded: 4, anchor: null, disclosureAllowed: true },
    });
    const { container } = render(
      <IntlProvider {...intl}>
        <ToldUs view={{ sentAt: SENT, answered: true, rows: [work] }} retryHref="/x" review={{ q1: review }} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByText('Review work sample'));
    expect(screen.getByText('The job needs level 4 of 5.')).toBeTruthy();
    expect(screen.getByText('Using AI as the task allowed never lowers a rating.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Clearly shown' }));
    const quote = screen.getByLabelText<HTMLTextAreaElement>('Passage you rely on');
    const note = screen.getByLabelText<HTMLTextAreaElement>('Why this rating, recorded in the audit log');
    fireEvent.change(quote, { target: { value: 'refund request' } });
    fireEvent.change(note, { target: { value: 'Clear reasoning.' } });
    expect(note.required).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Quote words from the candidate’s answer.')).toBeTruthy();
    expect(review).toHaveBeenCalled();
    // A refusal keeps everything she chose and typed.
    expect([quote.value, note.value]).toEqual(['refund request', 'Clear reasoning.']);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Clearly shown' }).checked).toBe(true);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('a refused note says so on its own field, not on the quote', async () => {
    const work = row({
      id: 'q1',
      answer: { kind: 'workSample' },
      workText: 'x',
      toReview: { levelNeeded: null, anchor: null, disclosureAllowed: false },
    });
    render(
      <IntlProvider {...intl}>
        <ToldUs
          view={{ sentAt: SENT, answered: true, rows: [work] }}
          retryHref="/x"
          review={{ q1: async () => ({ status: 'note' as const }) }}
        />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByText('Review work sample'));
    fireEvent.change(screen.getByLabelText('Passage you rely on'), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('Why this rating, recorded in the audit log'), { target: { value: 'y' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save review' }));
    expect(await screen.findByText('Write why, without email addresses or phone numbers.')).toBeTruthy();
    expect(screen.queryByText('Quote words from the candidate’s answer.')).toBeNull();
  });

  it('a reviewed sample says its rating and offers no form', () => {
    show({ sentAt: SENT, answered: true, rows: [row({ answer: { kind: 'workSample' }, review: 'clearly_shown' })] });
    expect(screen.getByText('Work sample · Reviewed: Clearly shown')).toBeTruthy();
    expect(screen.queryByText('Review work sample')).toBeNull();
  });
});
