// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PlacesLine } from './PlacesLine.tsx';

// AIV-P2-207: "4 of 10 places used" above the members table (R-Team artboard).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

describe('the places line', () => {
  it('says how many places are used and who uses one', async () => {
    const { container } = render(
      <IntlProvider {...intl}>
        <PlacesLine places={{ used: 4, limit: 10 }} />
      </IntlProvider>,
    );
    expect(screen.getByText('4 of 10 places used')).toBeTruthy();
    expect(
      screen.getByText('The owner, admins and recruiters use a place. Hiring owners and interviewers are always free.'),
    ).toBeTruthy();
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
  });

  it('still draws when more places are used than the plan has', () => {
    render(
      <IntlProvider {...intl}>
        <PlacesLine places={{ used: 12, limit: 10 }} />
      </IntlProvider>,
    );
    expect(screen.getByText('12 of 10 places used')).toBeTruthy();
  });
});
