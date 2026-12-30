// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CandidateErrorPage from './(candidate)/error.tsx';
import ClientErrorPage from './(client)/error.tsx';
import OpsErrorPage from './(ops)/ops/error.tsx';
import RecruiterErrorPage from './(recruiter)/app/error.tsx';
import GlobalErrorPage from './global-error.tsx';
import RootErrorPage from './error.tsx';
import CandidatesNestedError from './(candidate)/jobs/(list)/error.tsx';
import RubricNestedError from './(recruiter)/app/jobs/(job)/[jobId]/rubric/error.tsx';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const fetchSpy = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
vi.stubGlobal('fetch', fetchSpy);

const secret = 'select * from candidates failed for sara@example.com';
const crash = Object.assign(new Error(secret), { digest: 'a1b2c3' });

async function show(Page: (props: { error: unknown; retry: () => void }) => React.ReactNode, retry = vi.fn()) {
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <Page error={crash} retry={retry} />
    </IntlProvider>,
  );
  return retry;
}

describe('Scenario Outline: A server error shows a reference and the surface’s own wording', () => {
  it.each([
    ['site', RootErrorPage, 'Go to Credalent'],
    ['candidate site', CandidateErrorPage, 'Browse jobs'],
    ['recruiter app', RecruiterErrorPage, 'Go to your desk'],
    ['client link', ClientErrorPage, 'Ask the recruiter who sent the link'],
    ['operations', OpsErrorPage, 'Go to overview'],
  ])('%s: title, code, reference, actions and none of the error text', async (_surface, Page, action) => {
    const retry = await show(Page);
    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong on our side' })).toBeDefined();
    expect(screen.getByText('500')).toBeDefined();
    expect(screen.getByText('Reference a1b2c3')).toBeDefined();
    expect(screen.getByText(action)).toBeDefined();
    // AIV-P2-248: the way out (a link, or whom to ask) comes before "Try again".
    expect(screen.getByText(action).nextElementSibling?.textContent).toBe('Try again');
    expect(document.body.textContent).not.toMatch(/select|candidates|example\.com/);
    // AIV-P1-347: never indexed.
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: reported window.location.pathname itself -> this test failed (the token was sent)
  it('hides the reference line when there is no digest and still reports the surface, its token left out', async () => {
    window.history.replaceState(null, '', '/r/Xk9_Tok3n');
    render(
      <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
        <RootErrorPage error={new Error(secret)} retry={vi.fn()} />
      </IntlProvider>,
    );
    expect(document.body.textContent).not.toMatch(/Reference/);
    await waitFor(() =>
      expect(fetchSpy).toHaveBeenLastCalledWith(
        '/api/client-error',
        expect.objectContaining({ body: JSON.stringify({ surface: 'site', route: '/r/[id]' }) }),
      ),
    );
  });
});

describe('nested section error pages and the crash page (AIV-P1-347)', () => {
  // SAFETY: mutation check: withReportedError dropped the ReferenceLine -> this test failed (no Reference on a section page)
  it.each([
    ['public jobs list', CandidatesNestedError, 'candidate'],
    ['rubric', RubricNestedError, 'recruiter'],
  ])('%s: keeps its own state and adds the reference, never the error text', async (_name, Page, surface) => {
    await show(Page);
    expect(screen.getByText('Reference a1b2c3')).toBeDefined();
    expect(document.body.textContent).not.toMatch(/select|candidates failed|example\.com/);
    await waitFor(() =>
      expect(fetchSpy).toHaveBeenLastCalledWith(
        '/api/client-error',
        expect.objectContaining({ body: JSON.stringify({ digest: 'a1b2c3', surface, route: '/' }) }),
      ),
    );
  });

  // SAFETY: mutation check: rendered error.message in global-error -> this test failed (the message was on the page)
  it('global-error is branded, static, noindex and shows the reference and not the error text', async () => {
    const retry = vi.fn();
    render(<GlobalErrorPage error={crash} retry={retry} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Something went wrong on our side' })).toBeDefined();
    expect(screen.getByText('Credalent')).toBeDefined();
    expect(screen.getByText('Reference a1b2c3')).toBeDefined();
    expect(document.body.textContent).not.toMatch(/select|candidates|example\.com/);
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
