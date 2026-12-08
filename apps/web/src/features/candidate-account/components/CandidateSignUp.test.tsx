// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initialSignUpState } from '../domain/signup.ts';
import { CandidateSignUp } from './CandidateSignUp.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

describe('CandidateSignUp', () => {
  it('the sign-up card states that paying never changes ranking (rule 1.8)', () => {
    render(
      <IntlProvider {...intl}>
        <CandidateSignUp
          step="signedOut"
          startAction={vi.fn()}
          next="/candidates"
          workTypes={[]}
          plusEnabled={false}
          action={vi.fn()}
          state={initialSignUpState('')}
          pending={false}
        />
      </IntlProvider>,
    );
    expect(screen.getByText('Paying never changes how recruiters rank you.')).toBeDefined();
  });
});
