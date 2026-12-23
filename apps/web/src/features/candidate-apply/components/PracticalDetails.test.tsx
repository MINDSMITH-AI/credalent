// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { detailsOf, NO_DETAILS, type FactsDraft } from '../domain/practicalDetails.ts';
import { PracticalDetails } from './PracticalDetails.tsx';

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const seen = vi.fn<(draft: FactsDraft) => void>();
function Form() {
  const [draft, setDraft] = useState(NO_DETAILS);
  const change = (next: FactsDraft) => {
    seen(next);
    setDraft(next);
  };
  return <PracticalDetails id="d" draft={draft} errors={{}} onChange={change} asks={['salary']} />;
}

describe('PracticalDetails: the candidate’s salary expectation (AIV-P1-723)', () => {
  it('Scenario Outline: One amount is asked, and 18000 AED is sent as both ends in minor units', async () => {
    render(
      <IntlProvider {...intl}>
        <Form />
      </IntlProvider>,
    );
    expect(screen.queryByLabelText('To')).toBeNull();
    await userEvent.type(screen.getByLabelText('Minimum amount'), '18000');
    // SAFETY: mutation check: `max: e.target.value` removed from the amount's onChange -> this failed (refused, no salary).
    expect(detailsOf(seen.mock.lastCall?.[0] ?? NO_DETAILS).facts?.salary).toEqual({
      minMinor: 1_800_000,
      maxMinor: 1_800_000,
      currency: 'AED',
    });
  });
});
