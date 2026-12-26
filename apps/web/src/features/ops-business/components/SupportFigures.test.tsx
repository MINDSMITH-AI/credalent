// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Book } from '../domain/book.ts';
import { supportFiguresView } from '../domain/supportFigures.ts';
import { aRequest, emptyBook, paying } from '../testBook.ts';
import { SupportFigures } from './SupportFigures.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const draw = (book: Book, mayOpenList = false) =>
  render(
    <IntlProvider {...intl}>
      <SupportFigures view={supportFiguresView(book)} mayOpenList={mayOpenList} />
    </IntlProvider>,
  );

describe('Business support', () => {
  it('Scenario: Support figures come from the support index, and passes axe', async () => {
    const { container } = draw(
      emptyBook({
        pilot: false,
        money: true,
        companies: [paying('team')],
        requests: [aRequest('2026-12-10', { workspaceId: 'team', assigneeUserId: 'r' })],
        team: [{ id: 'r', name: 'Rania K' }],
      }),
      true,
    );
    expect(screen.getByText('Requests in December')).toBeTruthy();
    expect(screen.getAllByText('20 min').length).toBeGreaterThan(0);
    expect(screen.getByText('Ratings: 1. Poor 0, Fine 0, Great 1.')).toBeTruthy();
    expect(screen.getAllByText('Companies on Team').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rania K').length).toBeGreaterThan(0);
    expect(screen.getByText('No support cost is entered for December.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the list' }).getAttribute('href')).toBe('/ops/support');
    expect(container.textContent).not.toMatch(/of 5|@/);
    const found = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(found.violations).toEqual([]);
  });

  it('Scenario: A figure with no records reads "Not yet available", and no cost without the Owner', () => {
    draw(emptyBook());
    // The five tiles, the chart, the subjects and the comparison.
    expect(screen.getAllByText('Not yet available')).toHaveLength(8);
    expect(screen.queryByText('What support costs')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open the list' })).toBeNull();
    expect(screen.queryByText('0%')).toBeNull();
  });
});
