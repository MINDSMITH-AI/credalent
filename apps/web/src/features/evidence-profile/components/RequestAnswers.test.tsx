// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AnswerRow, AnswersView } from '../domain/answers.ts';
import { RequestAnswers, RequestAnswersLoading } from './RequestAnswers.tsx';

// AIV-P1-276: "Answers to your request" and its states. Synthetic cast only (personas.md): Lukas Schmidt.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const AT = new Date('2026-12-06T10:00:00.000Z');
const row = (over: Partial<AnswerRow>): AnswerRow => ({
  competencyId: 'e2e',
  name: 'End-to-end testing',
  linkItem: false,
  answer: 'file',
  fileName: 'e2e-approach.docx',
  href: '/api/files/f-e2e/link',
  answeredAt: AT,
  status: 'used',
  ...over,
});
const answered: AnswersView = {
  sentAt: AT,
  answered: true,
  rows: [
    row({}),
    row({
      competencyId: 'api',
      name: 'API testing',
      fileName: 'api-tests.docx',
      href: '/api/files/f-api/link',
      status: 'not_inspected',
    }),
    row({
      competencyId: 'strategy',
      name: 'Test strategy',
      answer: 'cannot_share',
      fileName: null,
      href: null,
      status: null,
    }),
  ],
};
const draw = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const rowOf = (name: string) => screen.getByText(name).closest('li') as HTMLElement;

describe('RequestAnswers', () => {
  it('Scenario: The answers block lists every answer with its status, and Inspect for a recruiter', () => {
    draw(<RequestAnswers answers={answered} retryHref="/app/candidates/p1?job=j1" />);
    expect(screen.getByRole('heading', { name: 'Answers to your request' })).toBeTruthy();
    const e2e = within(rowOf('End-to-end testing'));
    expect(e2e.getByText(/^e2e-approach\.docx · /)).toBeTruthy();
    expect(e2e.getByText('Used as evidence')).toBeTruthy();
    expect(e2e.getByRole('link', { name: 'See End-to-end testing' }).getAttribute('href')).toBe('#competency-e2e');
    const inspect = within(rowOf('API testing')).getByRole('link', {
      name: 'Inspect the answer for API testing, opens in a new tab',
    });
    expect(inspect.getAttribute('href')).toBe('/api/files/f-api/link');
    expect(within(rowOf('API testing')).getByText('Not inspected yet')).toBeTruthy();
    expect(within(rowOf('Test strategy')).getByText(/^I cannot share this/)).toBeTruthy();
    expect(within(rowOf('Test strategy')).queryByRole('link')).toBeNull();
  });

  it('Scenario: The answer says the next step: read, a claim, ask an independent source, never only "used"', async () => {
    const { container } = draw(
      <RequestAnswers answers={{ ...answered, rows: [row({ status: 'claim', next: 'source' })] }} retryHref="/x" />,
    );
    const e2e = within(rowOf('End-to-end testing'));
    expect(e2e.getByText('Read, counts as a claim')).toBeTruthy();
    expect(e2e.queryByText('Used as evidence')).toBeNull();
    expect(e2e.getByText(/counts zero until an independent source confirms it\. Next step: ask one/)).toBeTruthy();
    expect(e2e.getByRole('link', { name: 'See End-to-end testing' })).toBeTruthy();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('never tells a recruiter to ask a source about a note, or about a certificate its issuer confirmed', () => {
    draw(
      <RequestAnswers
        answers={{
          ...answered,
          rows: [
            row({ answer: 'note', status: 'claim', next: 'work' }),
            row({ competencyId: 'api', name: 'API testing', status: 'claim', next: 'issued' }),
          ],
        }}
        retryHref="/x"
      />,
    );
    expect(within(rowOf('End-to-end testing')).getByText(/nothing to inspect behind a note/)).toBeTruthy();
    expect(within(rowOf('API testing')).getByText(/^The issuer confirmed it is held/)).toBeTruthy();
    expect(screen.queryByText(/until an independent source/)).toBeNull();
  });

  it('Scenario: A hiring owner sees the status, not the file: no name and no Inspect', () => {
    const owner = { ...answered, rows: answered.rows.map((r) => ({ ...r, fileName: null, href: null })) };
    draw(<RequestAnswers answers={owner} retryHref="/x" />);
    expect(screen.queryByRole('link', { name: /^Inspect/ })).toBeNull();
    expect(within(rowOf('End-to-end testing')).getByText(/^A file · /)).toBeTruthy();
    expect(within(rowOf('End-to-end testing')).getByText('Used as evidence')).toBeTruthy();
  });

  it('Scenario Outline: sent on 6 Dec with no reply reads "Waiting for an answer, sent 6 December 2026"', () => {
    draw(<RequestAnswers answers={{ sentAt: AT, answered: false, rows: [] }} retryHref="/x" />);
    expect(screen.getByText('Waiting for an answer, sent 6 December 2026')).toBeTruthy();
  });

  it('Scenario Outline: failed to load says so and offers "Try again"', () => {
    draw(<RequestAnswers answers="failed" retryHref="/app/candidates/p1?job=j1" />);
    expect(screen.getByText(/We could not load the answers to your request/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Try again' }).getAttribute('href')).toBe('/app/candidates/p1?job=j1');
  });

  it('Scenario Outline: loading shows a skeleton with an accessible name', () => {
    draw(<RequestAnswersLoading />);
    expect(screen.getByRole('status', { name: 'Loading the answers to your request…' })).toBeTruthy();
  });
});

const asked = (state: 'waiting' | 'received' | 'declined', answer: AnswerRow['answer'], over = {}) =>
  row({
    competencyId: state,
    name: state,
    answer,
    asked: { for: 'certificate', state, at: AT, credential: null, recordSourceId: null, ...over },
  });
describe('what was asked for by name (AIV-P1-561)', () => {
  it('each requested source reads Waiting, Received or Declined with its date, even before she answers', () => {
    draw(<RequestAnswers answers={{ sentAt: AT, answered: false, rows: [asked('waiting', null)] }} retryHref="/x" />);
    expect(screen.getByText('Certificate: Waiting since 6 December 2026')).toBeTruthy();
    cleanup();
    draw(
      <RequestAnswers
        answers={{ ...answered, rows: [asked('received', 'file'), asked('declined', 'cannot_share')] }}
        retryHref="/x"
      />,
    );
    expect(screen.getByText('Certificate: Received 6 December 2026')).toBeTruthy();
    expect(screen.getByText('Certificate: Declined 6 December 2026')).toBeTruthy();
  });

  it('records details only where the member has the action, and says when the issuer confirmed it', async () => {
    const credential = {
      sourceId: 's1',
      issuer: 'Example Testing Institute',
      name: 'Testing Foundation',
      awardedOn: null,
      confirmed: false,
    };
    const rows = [asked('received', 'file', { recordSourceId: 's1', credential })];
    const { container } = draw(
      <RequestAnswers
        answers={{ ...answered, rows, claims: [{ id: 'i1', text: 'Testing Foundation certified' }] }}
        retryHref="/x"
        record={{ s1: async () => ({ status: 'saved' as const }) }}
      />,
    );
    fireEvent.click(screen.getByText('Record details'));
    expect(screen.getByLabelText('Issuer’s verification link')).toBeTruthy();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    cleanup();
    draw(
      <RequestAnswers
        answers={{ ...answered, rows: [asked('received', 'file', { credential: { ...credential, confirmed: true } })] }}
        retryHref="/x"
      />,
    );
    expect(screen.getByText('Testing Foundation, Example Testing Institute · Confirmed by the issuer')).toBeTruthy();
    expect(screen.queryByText('Record details')).toBeNull();
  });
});

it('a refused certificate record keeps what was typed and chosen (AIV-P1-561)', async () => {
  const rows = [asked('received', 'file', { recordSourceId: 's1' })];
  draw(
    <RequestAnswers
      answers={{ ...answered, rows, claims: [{ id: 'i1', text: 'Testing Foundation certified' }] }}
      retryHref="/x"
      record={{ s1: async () => ({ status: 'link' as const }) }}
    />,
  );
  fireEvent.click(screen.getByText('Record details'));
  const issuer = screen.getByLabelText<HTMLInputElement>('Issuer');
  const name = screen.getByLabelText<HTMLInputElement>('Certificate name');
  const date = screen.getByLabelText<HTMLInputElement>('Date');
  fireEvent.change(issuer, { target: { value: 'Example Testing Institute' } });
  fireEvent.change(name, { target: { value: 'Testing Foundation' } });
  fireEvent.change(date, { target: { value: '2026-05-01' } });
  const confirmed = screen.getByRole<HTMLInputElement>('checkbox');
  fireEvent.click(confirmed);
  const supports = screen.getByLabelText('Claim it supports (optional)').parentElement?.querySelector('select');
  fireEvent.change(supports as HTMLSelectElement, { target: { value: 'i1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
  expect(await screen.findByText('Give the issuer’s https verification link.')).toBeTruthy();
  expect([issuer.value, name.value, date.value, confirmed.checked, supports?.value]).toEqual([
    'Example Testing Institute',
    'Testing Foundation',
    '2026-05-01',
    true,
    'i1',
  ]);
});
