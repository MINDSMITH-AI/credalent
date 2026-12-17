// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StatusPage } from './StatusPage.tsx';

afterEach(cleanup);

describe('The status page (AIV-P1-451)', () => {
  it('draws the shared logo and a footer whose links are the real legal pages', async () => {
    render(await StatusPage({ code: '404', title: 'Page not found' }));
    expect(screen.getByRole('banner').textContent).toBe('Credalent');
    const footer = screen.getByRole('contentinfo');
    expect(
      ['Privacy', 'Terms', 'Contact'].map((name) => screen.getByRole('link', { name }).getAttribute('href')),
    ).toEqual(['/privacy', '/terms', '/contact']);
    expect(footer.textContent).toContain('Data stays in the UAE');
  });
});
