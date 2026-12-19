// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { JobSearch } from './JobSearch.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (props: Parameters<typeof JobSearch>[0] = {}) =>
  render(
    <IntlProvider {...intl}>
      <JobSearch {...props} />
    </IntlProvider>,
  );

describe('JobSearch (AIV-P1-377)', () => {
  it('names its box, posts a GET form to /jobs and has one secondary Search button', () => {
    show();
    const box = screen.getByRole('searchbox', { name: 'Search jobs' });
    expect(box.closest('form')?.getAttribute('action')).toBe('/jobs');
    expect(box.getAttribute('name')).toBe('q');
    expect(screen.getByRole('button', { name: 'Search' })).toBeDefined();
  });

  it('keeps the query and the chosen filters, and sends none for All', () => {
    show({ q: 'Pastry chef', family: 'sales', city: 'riyadh' });
    expect(screen.getByRole('searchbox', { name: 'Search jobs' })).toHaveProperty('value', 'Pastry chef');
    expect(document.querySelector<HTMLInputElement>('input[name=family]')?.value).toBe('sales');
    expect(document.querySelector<HTMLInputElement>('input[name=city]')?.value).toBe('riyadh');
    cleanup();
    show({ q: 'x' });
    expect(document.querySelector('input[name=family]')).toBeNull();
    expect(document.querySelector('input[name=city]')).toBeNull();
  });
});
