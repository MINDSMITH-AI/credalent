import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { contrast, resolveColour, type Theme } from '../test/theme.ts';
import { BrandScope, BrandTile, type BrandAccent } from './BrandTile.tsx';

const ACCENTS: BrandAccent[] = ['teal', 'ink', 'mulberry', 'amber'];

describe('BrandTile (AIV-P2-077)', () => {
  it('shows the logo as one named image when there is one', () => {
    render(
      <BrandTile label="Gulf Talent Partners logo" initials="GT" logoSrc="/app/branding/logo?v=1" accent="teal" />,
    );
    const logo = screen.getByRole('img', { name: 'Gulf Talent Partners logo' });
    expect(logo.tagName).toBe('IMG');
    expect(logo.getAttribute('src')).toBe('/app/branding/logo?v=1');
  });

  it.each(ACCENTS)('without a logo shows the initials on the %s accent, readable in light and dark', (accent) => {
    render(<BrandTile label="Gulf Talent Partners logo" initials="GT" accent={accent} />);
    const tile = screen.getByRole('img', { name: 'Gulf Talent Partners logo' });
    expect(tile.textContent).toBe('GT');
    expect(tile.className).toContain(`bg-accent-${accent}`);
    for (const theme of ['light', 'dark'] as Theme[])
      expect(
        contrast(resolveColour('text-on-accent', theme) ?? '', resolveColour(`bg-accent-${accent}`, theme) ?? ''),
      ).toBeGreaterThanOrEqual(4.5);
  });
});

describe('BrandScope (ADR-016 point 8)', () => {
  it('scopes the colour and its text colour as variables for a brand tile', () => {
    const { container } = render(
      <BrandScope color="#FFDA33" onColor="#000000">
        <BrandTile label="Harbour logo" initials="HT" accent="ink" brand />
      </BrandScope>,
    );
    expect((container.firstChild as HTMLElement).style.getPropertyValue('--brand')).toBe('#FFDA33');
    expect((container.firstChild as HTMLElement).style.getPropertyValue('--on-brand')).toBe('#000000');
    expect(screen.getByRole('img', { name: 'Harbour logo' }).className).toContain('bg-(--brand)');
  });

  it('an inverse tile reads the band colour as its text on the text colour', () => {
    render(
      <BrandScope color="#7A2A5E" onColor="#FFFFFF">
        <BrandTile label="Harbour logo" initials="HT" accent="ink" brand="inverse" />
      </BrandScope>,
    );
    expect(screen.getByRole('img', { name: 'Harbour logo' }).className).toContain('bg-(--on-brand)');
  });

  // SAFETY: mutation check: removed the HEX test -> "sets nothing for a value that is not #RRGGBB" failed
  it.each(['red', '#FFF', 'url(https://x.example/t.gif)', '#FFDA33;background:url(x)', 'var(--x)'])(
    'sets nothing for a value that is not #RRGGBB: %s',
    (bad) => {
      const { container } = render(
        <BrandScope color={bad} onColor="#000000">
          <span>x</span>
        </BrandScope>,
      );
      expect((container.firstChild as HTMLElement).getAttribute('style')).toBeNull();
    },
  );
});
