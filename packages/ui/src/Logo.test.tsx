import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Logo } from './Logo.tsx';
import { Panel } from './Panel.tsx';
import { PublicFooter } from './PublicFooter.tsx';
import { PublicHeader } from './PublicHeader.tsx';

describe('Logo (AIV-P1-334)', () => {
  it('is the cobalt tile, white C and mint tick (fixed brand tokens), then the wordmark', () => {
    const { container } = render(<Logo wordmark="Credalent" />);
    expect(screen.getByText('Credalent')).toBeTruthy();
    expect(container.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
    expect(container.innerHTML.match(/(?:stroke|fill)-(?:brand-mint|on-brand|brand|hl)\b/g)).toEqual([
      'fill-brand',
      'stroke-on-brand',
      'stroke-brand-mint',
    ]);
  });

  it('adds a suffix lockup only when asked', () => {
    const { rerender } = render(<Logo wordmark="Credalent" />);
    expect(screen.queryByText('for candidates')).toBeNull();
    rerender(<Logo wordmark="Credalent" suffix="for candidates" />);
    expect(screen.getByText('for candidates')).toBeTruthy();
  });

  it('stacks the suffix under the wordmark for a narrow column, without the divider', () => {
    render(<Logo wordmark="Credalent" suffix="Operations" stacked />);
    expect(screen.getByText('Operations').className).not.toContain('border-s');
    expect(screen.getByText('Operations').parentElement?.className).toContain('flex-col');
  });
});

describe('PublicHeader and PublicFooter', () => {
  it('the header has a labelled Menu button and the footer a landmark with the links and the theme control', () => {
    render(
      <>
        <PublicHeader columnClassName="col" logo={<a href="#home">Home</a>} menuLabel="Menu" navLabel="Site">
          <a href="#jobs">Jobs</a>
        </PublicHeader>
        <PublicFooter
          columnClassName="col"
          copyright="© 2026 Credalent"
          residency="Data stays in the UAE"
          navLabel="Footer"
          links={[{ label: 'Privacy', href: '#privacy' }]}
          themeControl={<button type="button">Theme</button>}
        />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy();
    expect(screen.getByRole('contentinfo').textContent).toContain('Data stays in the UAE');
    expect(screen.getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('#privacy');
    expect(screen.getByRole('button', { name: 'Theme' })).toBeTruthy();
  });
});

describe('InkPanel and Logo under a workspace accent (AIV-P1-504)', () => {
  it('keep the brand fixed: the panel is on --panel with a mint eyebrow, the mark has no accent class', () => {
    const { container } = render(
      <div data-accent="mulberry">
        <Panel eyebrow="For recruiters" title="Hire on evidence" />
        <Logo wordmark="Credalent" />
      </div>,
    );
    const panel = container.querySelector('section');
    expect(panel?.className).toContain('bg-panel');
    expect(screen.getByText('For recruiters').className).toContain('text-brand-mint');
    expect(container.innerHTML).not.toMatch(/(?:bg|text|fill|stroke|border)-accent/);
    expect(container.querySelector('rect')?.getAttribute('class')).toBe('fill-brand');
  });
});
