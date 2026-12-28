// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { JobsListClient } from './JobsListClient.tsx';

// AIV-P1-765: "Add a job" is in the bottom bar, not in the header.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/app/jobs',
  useSearchParams: () => new URLSearchParams(),
}));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const bar = () => document.querySelector<HTMLElement>('[data-page-bar]');
const jobs = (add: string | null, addLocked: string | null = null) =>
  show(<JobsListClient header={{ title: 'Jobs', intro: 'Intro', add, addLocked }} rows={[]} canImport />);

describe('Jobs', () => {
  it('has "Add a job" in the bottom bar as its one primary, not in the header', () => {
    jobs('Add a job');
    const link = within(bar() as HTMLElement).getByRole('link', { name: 'Add a job' });
    expect(link.getAttribute('href')).toBe('/app/jobs/new');
    expect(screen.getAllByRole('link', { name: 'Add a job' })).toHaveLength(1);
  });

  it('has no bar for a role that may not add a job', () => {
    jobs(null);
    expect(screen.queryByRole('link', { name: 'Add a job' })).toBeNull();
    expect(bar()).toBeNull();
  });

  it('keeps "Add a job" locked, with its reason, at the plan’s limit', async () => {
    jobs('Add a job', 'Your plan has 3 of 3 live jobs.');
    const locked = within(bar() as HTMLElement).getByRole('button', { name: /Add a job/ });
    await userEvent.click(locked);
    expect(screen.queryByRole('link', { name: 'Add a job' })).toBeNull();
    expect(document.body.textContent).toContain('Your plan has 3 of 3 live jobs.');
  });
});
