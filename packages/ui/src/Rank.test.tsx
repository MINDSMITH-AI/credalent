import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Rank } from './Rank.tsx';

afterEach(cleanup);

describe('Rank', () => {
  it('shows its place as a number', () => {
    render(<Rank n={3} />);
    expect(screen.getByText('3').className).toContain('rounded-full');
  });
});

describe('Rank top', () => {
  it('the top pick is brand fill with on-brand text', () => {
    render(<Rank n={1} top />);
    const el = screen.getByText('1');
    expect(el.className).toContain('bg-brand');
    expect(el.className).toContain('text-on-brand');
    expect(el.className).not.toContain('bg-surface-subtle');
  });
});
