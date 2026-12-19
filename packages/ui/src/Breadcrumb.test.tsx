// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Breadcrumb } from './Breadcrumb.tsx';

afterEach(cleanup);

describe('Breadcrumb', () => {
  it('names the trail, keeps the separators silent and marks the last item as the current page', () => {
    render(
      <Breadcrumb
        label="Breadcrumb"
        items={[
          <a key="j" href="#jobs">
            Jobs
          </a>,
          'Senior AI Engineer',
        ]}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav.textContent).toBe('Jobs/Senior AI Engineer');
    expect(screen.getByText('Senior AI Engineer').closest('li')?.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('/').getAttribute('aria-hidden')).toBe('true');
  });
});
