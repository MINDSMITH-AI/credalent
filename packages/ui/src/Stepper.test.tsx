import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Stepper } from './Stepper.tsx';

afterEach(cleanup);

function Weight({ from, max = 100, onChange }: { from: number; max?: number; onChange: (value: number) => void }) {
  const [value, setValue] = useState(from);
  return (
    <Stepper
      value={value}
      min={1}
      max={max}
      step={5}
      valueText={`${value}%`}
      label="Weight of Ledger correctness"
      decreaseLabel="Lower weight"
      increaseLabel="Raise weight"
      onValueChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('Stepper', () => {
  it('steps by 5 with the keyboard, announces only while focused, and passes axe', async () => {
    const onChange = vi.fn();
    const { container } = render(<Weight from={30} onChange={onChange} />);
    const value = container.querySelector('output');
    expect(value?.getAttribute('aria-live')).toBe('off');
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Lower weight' }));
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    await userEvent.keyboard(' ');
    expect(onChange.mock.calls).toEqual([[25], [30]]);
    expect(value?.textContent).toBe('30%');
    expect(value?.getAttribute('aria-live')).toBe('polite');
    expect(screen.getByRole('group', { name: 'Weight of Ledger correctness' })).toBeTruthy();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it.each([
    ['Lower weight', 3, 1],
    ['Raise weight', 98, 100],
  ])('%s stops at the bound and keeps the focus', async (name, from, bound) => {
    const onChange = vi.fn();
    render(<Weight from={from} onChange={onChange} />);
    const button = screen.getByRole('button', { name });
    await userEvent.click(button);
    await userEvent.click(button);
    expect(onChange.mock.calls).toEqual([[bound]]);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  it('minus brings a value typed past the maximum down to it, not past it', async () => {
    const onChange = vi.fn();
    render(<Weight from={100} max={91} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Lower weight' }));
    expect(onChange.mock.calls).toEqual([[91]]);
  });

  it('plus never lowers a value typed past the maximum', async () => {
    const onChange = vi.fn();
    render(<Weight from={120} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Raise weight' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
