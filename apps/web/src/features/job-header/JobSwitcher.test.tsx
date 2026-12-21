// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { guardLeaving } from '@/features/forms';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SwitchJob } from './domain/switcher.ts';
import { useJobSwitcherController } from './hooks/useJobSwitcherController.ts';
import { JobSwitcher } from './components/JobSwitcher.tsx';

let page: string | null = 'interviews';
vi.mock('./hooks/useCurrentJobPage.ts', () => ({ useCurrentJobPage: () => page }));
vi.mock('next/link', async () => {
  const { forwardRef } = await import('react');
  return {
    default: forwardRef<HTMLAnchorElement, { href: string }>(function Link({ href, ...rest }, ref) {
      // The router's navigation, as the test sees it: a click on the link goes to its href.
      return (
        // oxlint-disable-next-line jsx-a11y/anchor-has-content -- a stand-in for the router link, which has no text here
        <a
          ref={ref}
          href={href}
          {...rest}
          onClick={(event) => {
            event.preventDefault();
            navigated.push(href);
          }}
        />
      );
    }),
  };
});
const navigated: string[] = [];

afterEach(() => {
  cleanup();
  navigated.length = 0;
  page = 'interviews';
});
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const jobs: SwitchJob[] = [
  { id: 'j1', title: 'Senior AI Engineer', approved: true, closed: false },
  { id: 'j2', title: 'QA Automation Engineer', approved: true, closed: false },
  { id: 'j3', title: 'Senior Product Designer', approved: false, closed: false },
];

function Harness({ list = jobs }: { list?: SwitchJob[] }) {
  const view = useJobSwitcherController('j1', list);
  return <JobSwitcher view={view} jobId="j1" />;
}
const show = (list?: SwitchJob[]) =>
  render(
    <IntlProvider {...intl}>
      <Harness {...(list && { list })} />
    </IntlProvider>,
  );

describe('AIV-P1-712 Scenario: Switching keeps the section', () => {
  it('types "QA", chooses the job and lands on the same step of it', async () => {
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Switch job' }));
    await user.type(screen.getByRole('combobox', { name: 'Search jobs' }), 'QA');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['QA Automation EngineerOpen']);
    await user.click(screen.getByRole('option', { name: /QA Automation Engineer/ }));
    expect(navigated).toEqual(['/app/jobs/j2/interviews']);
  });

  it('falls back to the Scoring guide on a job whose step is locked, naming the step', async () => {
    page = 'evidence';
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Switch job' }));
    await user.click(screen.getByRole('option', { name: /Senior Product Designer/ }));
    expect(navigated).toEqual(['/app/jobs/j3/rubric?locked=evidence']);
  });
});

describe('AIV-P1-712 Scenario: Unsaved changes', () => {
  it('a switch from a page with unsaved changes asks first and does not navigate', async () => {
    const asked: string[] = [];
    const stop = guardLeaving((href) => asked.push(href));
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Switch job' }));
    await user.keyboard('{ArrowDown}{Enter}');
    stop();
    expect(asked).toEqual(['/app/jobs/j2/interviews']);
    expect(navigated).toEqual([]);
  });
});

describe('AIV-P1-712 Scenario: Keyboard', () => {
  it('Enter opens it, the arrow keys move, Enter selects, and Escape returns focus to its button', async () => {
    show();
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: 'Switch job' });
    button.focus();
    await user.keyboard('{Enter}');
    const box = screen.getByRole('combobox', { name: 'Search jobs' });
    expect(box.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0]?.id);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(navigated).toEqual(['/app/jobs/j2/interviews']);
    cleanup();
    show();
    const again = screen.getByRole('button', { name: 'Switch job' });
    await user.click(again);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(document.activeElement).toBe(again);
  });

  it('a title that is not listed finds nothing, and the list holds only the jobs it was given', async () => {
    show([jobs[0] as SwitchJob]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Switch job' }));
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.type(screen.getByRole('combobox'), 'Staff Backend');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No job matches. Check the title.')).toBeTruthy();
  });

  it('has no axe violations when open', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Switch job' }));
    const results = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations).toEqual([]);
  });
});
