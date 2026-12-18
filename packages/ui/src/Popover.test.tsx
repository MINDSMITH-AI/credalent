import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from './Button.tsx';
import { Popover } from './Popover.tsx';

const sample = (
  <Popover label="Apply link" trigger={<Button>Open</Button>}>
    <Button>Inside</Button>
  </Popover>
);

describe('Popover', () => {
  it('opens from the keyboard, names itself, and Escape closes it and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    render(sample);
    const trigger = screen.getByRole('button', { name: 'Open' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'Apply link' })).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
