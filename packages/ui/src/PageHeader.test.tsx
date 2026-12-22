import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageHeader } from './PageHeader.tsx';

describe('PageHeader', () => {
  // SAFETY: mutation check: description back to text-body text-text-2 -> failed
  it('draws the description at 13 px in text-3', () => {
    render(<PageHeader title="Jobs" description="Every open role" />);
    expect(screen.getByText('Every open role').className.split(' ')).toEqual(
      expect.arrayContaining(['text-meta', 'text-text-3']),
    );
  });

  // jsdom has no cascade: guard the source. Tailwind merges this rule with .hidden, so a bare :has() here beats lg:flex
  // and hides the whole sidebar at desktop width.
  // SAFETY: mutation check: :where() removed from hidden-without-controls -> failed
  it('keeps hidden-without-controls at one-class specificity so lg:flex still wins', () => {
    const css = readFileSync(join(__dirname, 'styles.css'), 'utf8');
    expect(css).toMatch(/&:where\(:not\(:has\(button, a, input, select\)\)\)/);
  });

  it('draws a step heading as an H2 at the section size, never a second title', () => {
    render(<PageHeader step title="Compare candidates" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Compare candidates' }).className).toBe(
      'wrap-anywhere font-display text-section',
    );
  });
});

it('breaks a title with no spaces, so it never widens the page (AIV-P1-E23)', () => {
  render(<PageHeader title={'x'.repeat(200)} />);
  expect(screen.getByRole('heading', { level: 1 }).className).toContain('wrap-anywhere');
});
