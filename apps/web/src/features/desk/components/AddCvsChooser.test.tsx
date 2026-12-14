// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AddCvsChooser } from './AddCvsChooser.tsx';

// AIV-P1-489: My desk's "Add CVs". Synthetic jobs.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (jobs: { id: string; title: string }[]) =>
  render(
    <IntlProvider {...intl}>
      <AddCvsChooser jobs={jobs} />
    </IntlProvider>,
  );

describe('Scenario: Desk "Add CVs" goes to a job\'s Add CVs page', () => {
  it('with one open job it goes straight to that job', () => {
    show([{ id: 'qa', title: 'QA Automation Engineer' }]);
    expect(screen.getByRole('link', { name: 'Add CVs' }).getAttribute('href')).toBe('/app/jobs/qa/import');
  });

  it('with several it asks "Which job?" and each choice is that job\'s Add CVs page', () => {
    show([
      { id: 'qa', title: 'QA Automation Engineer · Payments platform' },
      { id: 'qa2', title: 'QA Automation Engineer · Growth' },
      { id: 'de', title: 'Data Engineer' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Add CVs' }));
    const dialog = screen.getByRole('dialog', { name: 'Which job?' });
    expect(within(dialog).getByRole('link', { name: 'QA Automation Engineer · Growth' }).getAttribute('href')).toBe(
      '/app/jobs/qa2/import',
    );
    expect(within(dialog).getAllByRole('link')).toHaveLength(3);
  });
});
