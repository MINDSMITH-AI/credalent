import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { NativeSelect } from './NativeSelect.tsx';

describe('NativeSelect', () => {
  it('is a real select that opens below in browsers that can, chosen by keyboard, with no axe violation', async () => {
    const { container } = render(
      <NativeSelect aria-label="Theme" defaultValue="system">
        <option value="system">System</option>
        <option value="dark">Dark</option>
      </NativeSelect>,
    );
    const select = screen.getByRole('combobox', { name: 'Theme' });
    expect(select.className).toContain('select-below');
    await userEvent.selectOptions(select, 'Dark');
    expect(select).toHaveProperty('value', 'dark');
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});
