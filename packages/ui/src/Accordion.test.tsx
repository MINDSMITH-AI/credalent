import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Accordion } from './Accordion.tsx';

describe('Accordion', () => {
  // SAFETY: mutation check: dropped aria-expanded and the hidden panel -> both assertions failed
  it('is closed with its panel hidden, and Enter and Space toggle it with aria-expanded', async () => {
    const onOpenChange = vi.fn();
    render(
      <Accordion title="Links and reminders" onOpenChange={onOpenChange}>
        <input aria-label="Days" />
      </Accordion>,
    );
    const button = screen.getByRole('button', { name: 'Links and reminders' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('textbox', { name: 'Days' })).toBeNull();
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('textbox', { name: 'Days' })).toBeTruthy();
    await userEvent.keyboard(' ');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it('follows `open` when the caller controls it', () => {
    render(
      <Accordion title="Timings" open>
        <p>Body</p>
      </Accordion>,
    );
    expect(screen.getByRole('button', { name: 'Timings' }).getAttribute('aria-expanded')).toBe('true');
  });
});
