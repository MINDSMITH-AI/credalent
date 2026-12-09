import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IconChip } from './IconChip.tsx';

describe('IconChip', () => {
  it('shows only its icon, and its words are the accessible name', () => {
    render(<IconChip label="Applied to 3 jobs" icon={<svg aria-hidden="true" />} />);
    const chip = screen.getByRole('button', { name: 'Applied to 3 jobs' });
    expect(chip.textContent).toBe('');
    expect(chip.className).toContain('size-6.5');
  });
});
