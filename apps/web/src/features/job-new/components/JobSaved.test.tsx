// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { JobSaved } from './JobSaved.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

describe('Feature: Job saved (AIV-P1-165, AIV-P1-481)', () => {
  it('Scenario: Saving moves to the saved job: "Job saved" takes the focus, and nothing on it sends an email', () => {
    render(
      <IntlProvider {...intl}>
        <JobSaved />
      </IntlProvider>,
    );
    expect(document.activeElement?.textContent).toMatch(/^Job saved\./);
    expect(screen.getByText(/^Next: approve the scoring guide on this page\./)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
