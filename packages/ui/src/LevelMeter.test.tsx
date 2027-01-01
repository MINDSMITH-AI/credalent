import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { contrast, resolveColour } from '../test/theme.ts';
import { LevelMeter } from './LevelMeter.tsx';

const segments = (c: HTMLElement) => [...c.querySelectorAll('[aria-hidden="true"] > span')];

describe('LevelMeter', () => {
  // Mutation check: i <= level -> i < level -> every row failed.
  it.each([1, 4, 5])('level %i fills that many of five segments and reads its words', (level) => {
    const { container } = render(<LevelMeter level={level} label={`${level} of 5`} />);
    expect(screen.getByText(`${level} of 5`)).toBeTruthy();
    expect(segments(container)).toHaveLength(5);
    expect(segments(container).filter((s) => s.classList.contains('bg-text'))).toHaveLength(level);
  });

  // AIV-P1-557: the word and the number both read, and the filled segments are decorative, so no meaning is colour alone.
  it('reads the level word with its number and hides the segments from assistive technology', () => {
    const { container } = render(<LevelMeter level={4} label="Advanced (4 of 5)" />);
    expect(screen.getByText('Advanced (4 of 5)')).toBeTruthy();
    expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('a count of six (the ranking\'s "4 of 6") draws six segments, four filled', () => {
    const { container } = render(<LevelMeter level={4} of={6} label="4 of 6" />);
    expect(segments(container)).toHaveLength(6);
    expect(segments(container).filter((s) => s.classList.contains('bg-text'))).toHaveLength(4);
  });

  // AIV-P1-801, R3: 11 fixed segments pushed the ranking's last columns off its card.
  it.each([6, 11])('a count of %i takes the width of five levels, its words under it', (of) => {
    const { container } = render(<LevelMeter level={2} of={of} label={`2 of ${of}`} />);
    const track = container.querySelector('[aria-hidden="true"]');
    expect(track?.className).toContain('w-20.5');
    expect(segments(container)).toHaveLength(of);
    for (const s of segments(container)) expect(s.className).toContain('flex-1');
    expect(track?.parentElement?.className).toContain('flex-col');
  });

  it('draws 14 by 8 px segments, the .cr-str pip', () => {
    const { container } = render(<LevelMeter level={2} label="2 of 5" />);
    for (const s of segments(container)) expect(s.className).toMatch(/\bh-2\b.*\bw-3\.5\b|\bw-3\.5\b.*\bh-2\b/);
  });

  it.each(['light', 'dark'] as const)('%s: a filled segment keeps at least 3:1 on the surface', (theme) => {
    expect(
      contrast(resolveColour('bg-text', theme) ?? '', resolveColour('bg-surface', theme) ?? ''),
    ).toBeGreaterThanOrEqual(3);
  });
});
