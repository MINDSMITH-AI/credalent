// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { JobFactsFields } from './JobFactsFields.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (props: ComponentProps<typeof JobFactsFields>) =>
  render(
    <IntlProvider {...intl}>
      <JobFactsFields {...props} />
    </IntlProvider>,
  );

describe('Feature: the other stated details are editable (AIV-P1-687)', () => {
  it('labels every field, with no axe violation', async () => {
    const { container } = show({ values: { salaryCurrency: 'SAR', openings: '1' } });
    expect(screen.getByRole('group', { name: 'Other details from the description' })).toBeTruthy();
    expect((screen.getByLabelText('Currency') as HTMLInputElement).value).toBe('SAR');
    expect((screen.getByLabelText('Openings') as HTMLInputElement).value).toBe('1');
    // No period is chosen for the recruiter.
    expect((screen.getByLabelText('Paid per') as HTMLSelectElement).value).toBe('');
    for (const name of ['Salary from', 'Visa or work permit', 'Interview steps (one per line)'])
      expect(screen.getByLabelText(name).getAttribute('placeholder')).toBe('Not stated');
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('says what is invalid and what could not be read', () => {
    show({ values: { salaryCurrency: 'SAR', openings: '0' }, invalid: true, salaryNotRead: true });
    expect(screen.getByRole('alert').textContent).toContain('Check these details: Openings.');
    expect(screen.getByText('Could not read the salary from the description.')).toBeTruthy();
  });

  it('marks each failing field with its own message, and drops it once the field is fixed (AIV-P1-E23)', async () => {
    show({ values: { salaryMin: 'abc', salaryCurrency: 'SAR' }, invalid: true });
    const min = screen.getByLabelText('Salary from');
    expect(min.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('Salary from');
    expect(screen.getByLabelText('Currency').getAttribute('aria-invalid')).toBeNull();
    const user = userEvent.setup();
    await user.clear(min);
    await user.type(min, '100');
    expect(min.getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is filled from the keyboard, in order', async () => {
    const onChange = vi.fn();
    show({ values: {}, onChange });
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText('Employment type'));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText('Salary from'));
    await user.keyboard('5');
    expect(onChange).toHaveBeenCalledWith('salaryMin', '5');
  });
});
