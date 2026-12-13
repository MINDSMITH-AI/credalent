import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { FilterTabs } from './FilterTabs.tsx';

const tabs = [
  { value: 'all', label: 'All', count: 5 },
  { value: 'action', label: 'Needs your action', count: 2 },
];

function Tabs() {
  const [value, setValue] = useState('all');
  return <FilterTabs label="Filter applications" tabs={tabs} value={value} onValueChange={setValue} />;
}

describe('FilterTabs', () => {
  // SAFETY: mutation check: dropped aria-current from the tab -> this test failed
  it('marks only the current tab aria-current="page" and moves it with the arrow keys', async () => {
    render(<Tabs />);
    const all = screen.getByRole('radio', { name: /^All/ });
    const action = screen.getByRole('radio', { name: /^Needs your action/ });
    expect(all.getAttribute('aria-current')).toBe('page');
    expect(action.hasAttribute('aria-current')).toBe(false);
    all.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(action.getAttribute('aria-current')).toBe('page');
    expect(all.hasAttribute('aria-current')).toBe(false);
  });
});
