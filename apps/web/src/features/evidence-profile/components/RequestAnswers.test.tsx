// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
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
