import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button.tsx';
import { Menu } from './Menu.tsx';

const icon = <svg data-testid="icon" />;

function show(onShow = vi.fn(), onRemove = vi.fn()) {
  render(
    <div>
      <Menu
        trigger={<Button>More actions for Sara</Button>}
        items={[
          { id: 'show', label: 'Show competencies', icon, onSelect: onShow },
          { id: 'off', label: 'Re-assess', icon, onSelect: vi.fn(), disabled: true },
          {
            id: 'remove',
            label: 'Remove from job',
            name: 'Remove from job: Sara',
            icon,
            onSelect: onRemove,
            destructive: true,
          },
          { id: 'open', label: 'Open profile', icon, link: <a href="#p1">{''}</a> },
        ]}
      />
      <p>Below the menu</p>
    </div>,
  );
  return screen.getByRole('button', { name: 'More actions for Sara' });
}

describe('Menu (AIV-P1-672)', () => {
  it('opens over the page as a named menu, every item with an icon and its words', async () => {
    const button = show();
    expect(screen.queryByRole('menu')).toBeNull();
    await userEvent.click(button);
    const menu = screen.getByRole('menu', { name: 'More actions for Sara' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Show competencies',
      'Re-assess',
      'Remove from job',
      'Open profile',
    ]);
    for (const item of items) expect(item.querySelector('[aria-hidden="true"] [data-testid="icon"]')).not.toBeNull();
    // Radix positions it fixed beside the trigger: it is drawn outside the layout, so nothing below it moves.
    expect(menu.parentElement?.style.position).toBe('fixed');
    expect(screen.getByRole('menuitem', { name: 'Remove from job: Sara' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Open profile' }).getAttribute('href')).toBe('#p1');
    expect(screen.getByRole('menuitem', { name: 'Re-assess' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('keyboard: Enter opens on the first item, the arrows skip a disabled item, Escape returns focus', async () => {
    const button = show();
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement?.textContent).toBe('Show competencies');
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent).toBe('Remove from job');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  // SAFETY: mutation check: dropped the Content's Tab handler -> this test failed (Radix kept the menu open)
  it('Tab closes the open menu and returns focus to the trigger', async () => {
    const button = show();
    await userEvent.click(button);
    await userEvent.tab();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('a choice runs its action, closes the menu and returns focus to the trigger', async () => {
    const onRemove = vi.fn();
    const button = show(vi.fn(), onRemove);
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove from job: Sara' }));
    expect(onRemove).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('draws a destructive item in the error colour and a plain item in text-2 (AIV-P1-694)', async () => {
    await userEvent.click(show());
    expect(screen.getByRole('menuitem', { name: 'Remove from job: Sara' }).className).toContain('text-err-text');
    const plain = screen.getByRole('menuitem', { name: 'Show competencies' }).className;
    expect(plain).toContain('text-text-2');
    expect(plain).not.toContain('text-err-text');
  });
});
