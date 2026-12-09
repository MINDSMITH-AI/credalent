import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActionsMenu } from './ActionsMenu.tsx';

function Menu({ onOther = () => {} }: { onOther?: () => void }) {
  return (
    <ActionsMenu label="Actions" primary={<button type="button">Start interview</button>}>
      <a href="#compare">Compare</a>
      <button type="button" onClick={onOther}>
        Other
      </button>
    </ActionsMenu>
  );
}

describe('ActionsMenu', () => {
  // SAFETY: mutation check: aria-expanded={open} -> aria-expanded={false} -> failed (the button no longer reports the state)
  it('Scenario: The Actions button opens the other actions, which work as inline; Escape closes and returns focus', async () => {
    const onOther = vi.fn();
    render(<Menu onOther={onOther} />);
    const button = screen.getByRole('button', { name: 'Actions' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'Start interview' })).toBeTruthy();
    await userEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Compare' }));
    await userEvent.click(screen.getByRole('button', { name: 'Other' }));
    expect(onOther).toHaveBeenCalledOnce();
    // A button stays open (it may open a dialog); a link closes the menu.
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard('{Escape}');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('link', { name: 'Compare' }));
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape outside the menu leaves it open, and a press outside closes it', async () => {
    render(
      <>
        <button type="button">Elsewhere</button>
        <Menu onOther={vi.fn()} />
      </>,
    );
    const button = screen.getByRole('button', { name: 'Actions' });
    await userEvent.click(button);
    screen.getByRole('button', { name: 'Elsewhere' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  // SAFETY: mutation check: dropped the [role=dialog] exception -> this test failed (the menu closed behind the dialog)
  it('a press inside a dialog an action opened keeps the menu open, so focus can return to its trigger', async () => {
    render(
      <>
        <dialog open aria-label="Confirm">
          <button type="button">Inside the dialog</button>
        </dialog>
        <Menu onOther={vi.fn()} />
      </>,
    );
    const button = screen.getByRole('button', { name: 'Actions' });
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('button', { name: 'Inside the dialog' }));
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });
});
