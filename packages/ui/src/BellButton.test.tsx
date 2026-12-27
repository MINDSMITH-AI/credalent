import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { BellButton } from './BellButton.tsx';
import { Dialog } from './Dialog.tsx';

describe('BellButton', () => {
  it.each([
    [null, ''],
    [0, ''],
    [3, '3'],
    [100, '99+'],
  ])('with %s shows "%s", and says the number in its name only', (count, badge) => {
    render(<BellButton label="Notifications, some things need you" count={count} />);
    expect(screen.getByRole('button', { name: 'Notifications, some things need you' }).textContent).toBe(badge);
  });

  it('opens a dialog from the keyboard, and has the focus back after Escape', async () => {
    const { container } = render(
      <Dialog side title="What needs you" closeLabel="Close" trigger={<BellButton label="Notifications" count={1} />}>
        <p>One thing</p>
      </Dialog>,
    );
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'What needs you' })).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Notifications' }));
  });
});
