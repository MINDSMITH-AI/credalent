// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initialSignUpState } from '../domain/signup.ts';
import { CandidateSignUp, type CandidateSignUpProps } from './CandidateSignUp.tsx';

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
          job={null}
          workTypes={[]}
          plusPrice={null}
          action={vi.fn()}
          state={initialSignUpState('')}
          pending={false}
        />
      </IntlProvider>,
    );
    expect(screen.getByText('Paying never changes how recruiters rank you.')).toBeDefined();
  });
});

const PLUS = 'Create account and start Plus, AED 49 a month';
const CHECKOUT = '/candidates/plus/checkout';
/** The page with `step`, and where pressing a button posts as `next`. */
const mount = (over: Partial<CandidateSignUpProps>) => {
  const posted = vi.fn();
  const post = async (form: FormData) => posted(form.getAll('next'));
  render(
    <IntlProvider {...intl}>
      <CandidateSignUp
        step="signedOut"
        startAction={post}
        next="/candidates/me"
        job={null}
        workTypes={[]}
        plusPrice="AED 49"
        action={post}
        state={initialSignUpState('Sara Al Qahtani')}
        pending={false}
        {...over}
      />
    </IntlProvider>,
  );
  return async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(posted).toHaveBeenCalled());
    return posted.mock.calls[0]?.[0];
  };
};

describe('Scenario: Sign-up with Plus (AIV-P4-004)', () => {
  it('signed out, it comes back to sign-up on the way to the payment page', async () => {
    expect(await mount({})(PLUS)).toEqual([`/candidates/signup?next=${encodeURIComponent(CHECKOUT)}`]);
  });
  it('the last step of sign-up ends on the payment page', async () => {
    expect(await mount({ step: 'profile' })(PLUS)).toEqual([CHECKOUT]);
  });
  it('the free button keeps where the candidate was going', async () => {
    expect(await mount({ step: 'profile', next: '/jobs/senior-ai-engineer/apply' })('Create free account')).toEqual([
      '/jobs/senior-ai-engineer/apply',
    ]);
  });
  it('sent here to buy Plus, the free button still ends on My applications', async () => {
    const press = mount({ step: 'profile', next: CHECKOUT });
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([PLUS, 'Create free account']);
    expect(await press('Create free account')).toEqual(['/candidates/me']);
  });
  it('is not offered where Plus cannot be bought', () => {
    mount({ plusPrice: null, next: CHECKOUT });
    expect(screen.queryByRole('button', { name: /Plus/ })).toBeNull();
  });
});

describe('Scenario: A new applicant knows where they are (AIV-P1-788, F49)', () => {
  const next = '/jobs/qa-automation-engineer-000000000001/apply';
  it('names the job, offers an account first with sign-in beside it, and both come back to its application', async () => {
    const press = mount({ next, job: 'QA Automation Engineer', plusPrice: null });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Create a free account to apply for QA Automation Engineer' }),
    ).toBeTruthy();
    expect(screen.getAllByRole('button')[0]?.textContent).toBe('Create free account');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe(
      `/candidates/sign-in?next=${encodeURIComponent(next)}`,
    );
    expect(await press('Create free account')).toEqual([`/candidates/signup?next=${encodeURIComponent(next)}`]);
  });
});
