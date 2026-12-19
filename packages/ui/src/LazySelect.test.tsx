import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LazySelect } from './LazySelect.tsx';

describe('LazySelect', () => {
  it('looks like the select, loads it on the first press, and opens its list below at once', async () => {
    const onChange = vi.fn((event: React.ChangeEvent<HTMLSelectElement>) => event.target.value);
    render(
      <LazySelect aria-label="Theme" value="system" onChange={onChange}>
        <option value="system">System</option>
        <option value="dark">Dark</option>
      </LazySelect>,
    );
    const button = screen.getByRole('button', { name: 'Theme' });
    expect(button.textContent).toBe('System');
    expect(document.querySelector('select')).toBeNull();
    await userEvent.click(button);
    const list = await screen.findByRole('listbox');
    expect(list.closest('[data-side]')?.getAttribute('data-side')).toBe('bottom');
    await userEvent.click(screen.getByRole('option', { name: 'Dark' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange.mock.results[0]?.value).toBe('dark');
  });
});
