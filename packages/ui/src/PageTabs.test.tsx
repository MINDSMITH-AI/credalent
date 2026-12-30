// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, expect, it } from 'vitest';
import { PageTabs } from './PageTabs.tsx';

afterEach(cleanup);

const tabs = [
  { href: '/a', label: 'Overview' },
  { href: '/a/people', label: 'People' },
];

it('names the navigation, marks only the page shown and moves by keyboard', async () => {
  const { container } = render(<PageTabs label="Company" tabs={tabs} current="/a/people" />);
  expect(screen.getByRole('navigation', { name: 'Company' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'People' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('link', { name: 'Overview' }).hasAttribute('aria-current')).toBe(false);
  await userEvent.tab();
  expect(document.activeElement?.textContent).toBe('Overview');
  await userEvent.tab();
  expect(document.activeElement?.getAttribute('href')).toBe('/a/people');
  expect((await axe.run(container)).violations).toEqual([]);
});
