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
