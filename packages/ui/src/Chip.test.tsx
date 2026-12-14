import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { contrast, resolveColour, type Theme } from '../test/theme.ts';
import { Chip, ReviewBadge, StatusBadge, type ReviewStatus, type StatusBadgeStatus } from './Chip.tsx';

const cases: [StatusBadgeStatus, string, string][] = [
  ['supported', 'Supported', 'ok'],
  ['needsValidation', 'Needs validation', 'warn'],
  ['contradiction', 'Contradiction', 'err'],
  ['informational', 'Informational', 'info'],
];

describe('Scenario Outline: Status always carries an icon and a word', () => {
  // SAFETY: mutation check: StatusBadge dropped the icon -> '%s shows an icon and the word "%s"' failed (all four rows)
  it.each(cases)('%s shows an icon and the word "%s"', (status, word) => {
    render(<StatusBadge status={status} label={word} />);
    const badge = screen.getByText(word);
    expect(badge.textContent).toBe(word);
    const icon = badge.querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.querySelector('path')?.getAttribute('d')).toBeTruthy();
  });

  it('each status has its own icon', () => {
    render(
      <>
        {cases.map(([status, word]) => (
          <StatusBadge key={status} status={status} label={word} />
        ))}
      </>,
    );
    const paths = cases.map(([, word]) => screen.getByText(word).querySelector('path')?.getAttribute('d'));
    expect(new Set(paths).size).toBe(4);
  });
});

describe('Chip ink tone', () => {
  it('outlines in ink on the surface, with no status colour', () => {
    render(<Chip tone="ink">#1 · Top pick</Chip>);
    const classes = screen.getByText('#1 · Top pick').className.split(' ');
    expect(classes).toEqual(expect.arrayContaining(['border-text', 'bg-surface', 'text-text']));
  });
});

describe('StatusBadge tokens', () => {
  // SAFETY: mutation check: warn text-warn-text -> text-text-3 -> '%s (%s) uses its own %s tokens with 4.5:1 text in %s' failed (warn, both themes)
  const themed = cases.flatMap(([status, word, tone]) =>
    (['light', 'dark'] as const).map((theme): [StatusBadgeStatus, string, string, Theme] => [
      status,
      word,
      tone,
      theme,
    ]),
  );
  it.each(themed)('%s (%s) uses its own %s tokens with 4.5:1 text in %s', (status, word, tone, theme) => {
    render(<StatusBadge status={status} label={word} />);
    const classes = screen.getByText(word).className.split(' ');
    expect(classes).toEqual(expect.arrayContaining([`bg-${tone}-bg`, `text-${tone}-text`, `border-${tone}-border`]));
    const ratio = contrast(
      resolveColour(`text-${tone}-text`, theme) ?? '',
      resolveColour(`bg-${tone}-bg`, theme) ?? '',
    );
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  it.each<Theme>(['light', 'dark'])('a neutral Chip keeps 4.5:1 text in %s', (theme) => {
    render(<Chip>Applied to 5 roles</Chip>);
    const classes = screen.getByText('Applied to 5 roles').className.split(' ');
    expect(classes).toEqual(
      expect.arrayContaining([
        'bg-surface-subtle',
        'text-text-2',
        'rounded-tag',
        'text-chip',
        'min-h-6.5',
        // AIV-P1-530: a chip such as "Needs evidence" stays on one line.
        'whitespace-nowrap',
      ]),
    );
    expect(
      contrast(resolveColour('text-text-2', theme) ?? '', resolveColour('bg-surface-subtle', theme) ?? ''),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe('Chip ai tone', () => {
  it.each<Theme>(['light', 'dark'])('uses the ai tokens with 4.5:1 text in %s', (theme) => {
    render(<Chip tone="ai">Suggested</Chip>);
    expect(screen.getByText('Suggested').className.split(' ')).toEqual(
      expect.arrayContaining(['bg-ai-bg', 'text-ai-text', 'border-ai-border']),
    );
    expect(
      contrast(resolveColour('text-ai-text', theme) ?? '', resolveColour('bg-ai-bg', theme) ?? ''),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe('ReviewBadge', () => {
  const reviews: [ReviewStatus, string][] = [
    ['interview', 'Interview'],
    ['verifyFirst', 'Verify first'],
    ['maybe', 'Maybe'],
    ['moreEvidence', 'Needs more evidence'],
  ];

  // SAFETY: mutation check: gave Verify first and Maybe one shared glyph -> this test failed (3 distinct paths, not 4)
  it('shows its own icon and its word for each of the four review states', () => {
    render(
      <>
        {reviews.map(([review, word]) => (
          <ReviewBadge key={review} review={review} label={word} />
        ))}
      </>,
    );
    const paths = reviews.map(([, word]) => screen.getByText(word).querySelector('path')?.getAttribute('d'));
    expect(new Set(paths).size).toBe(4);
    expect(paths.every(Boolean)).toBe(true);
  });
});
