import tokens from '@credalent/tokens/tokens.json' with { type: 'json' };
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import RootLayout from './layout.tsx';

let themeCookie: string | undefined;
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (themeCookie === undefined ? undefined : { value: themeCookie }) }),
}));
vi.mock('next/font/local', () => ({ default: () => ({ variable: 'font' }) }));

const firstPaintTheme = async () =>
  ((await RootLayout({ children: null })) as ReactElement<{ 'data-theme'?: string }>).props['data-theme'];

describe('Scenario: Dark theme persists without a flash', () => {
  // SAFETY: mutation check: data-theme back to the literal "light" -> this test failed
  it('the server-rendered <html> carries the theme from the cookie, so the first paint is dark on #0B1226', async () => {
    themeCookie = 'dark';
    expect(await firstPaintTheme()).toBe('dark');
    expect(tokens.color.dark.bg).toBe('#0B1226');
  });

  // SAFETY: mutation check: a missing cookie rendered as "light" -> this test failed
  it('without a cookie <html> has no data-theme, so the system scheme decides in CSS', async () => {
    themeCookie = undefined;
    expect(await firstPaintTheme()).toBeUndefined();
  });

  it('an explicit light choice is kept (it wins over a dark system)', async () => {
    themeCookie = 'light';
    expect(await firstPaintTheme()).toBe('light');
  });
});

describe('Scenario: Keyboard users can skip the navigation', () => {
  // SAFETY: mutation check: pointed the skip link at #nowhere -> this test failed
  it('the first thing in <body> is a link to the page main', async () => {
    themeCookie = undefined;
    const html = (await RootLayout({ children: null })) as ReactElement<{ children: ReactElement }>;
    const [first] = (html.props.children.props as { children: ReactElement<{ href: string }>[] }).children;
    expect(first?.type).toBe('a');
    expect(first?.props.href).toBe('#content');
  });
});
