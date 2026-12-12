import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TaskList, TaskRow, type Task } from './TaskRow.tsx';

const task = (id: string): Task => ({
  id,
  icon: <svg />,
  title: `Review task ${id}`,
  context: `Context ${id}`,
  actionLabel: `Open ${id}`,
  onAction: () => undefined,
});

describe('TaskRow (credalent-blue TaskRow)', () => {
  it('shows a decorative tile, a heading, one context line and one button; the row is no link', async () => {
    const onAction = vi.fn();
    const { container } = render(<TaskRow {...task('a')} tone="err" onAction={onAction} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Review task a' })).toBeTruthy();
    expect(screen.getByText('Context a')).toBeTruthy();
    expect(container.querySelector('[aria-hidden="true"]')?.className).toContain('bg-err-bg');
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.firstElementChild?.className).toContain('min-h-11');
    await userEvent.click(screen.getByRole('button', { name: 'Open a' }));
    expect(onAction).toHaveBeenCalledOnce();
  });

  it('with href the action is a link styled as the button', () => {
    render(<TaskRow {...task('a')} href="/app/packs" />);
    expect(screen.getByRole('link', { name: 'Open a' }).getAttribute('href')).toBe('/app/packs');
  });

  // SAFETY: mutation check: primary={i === 0} -> primary -> every row's button was primary and this test failed
  it('TaskList makes only the first button primary and shows at most five rows, then the more link', () => {
    const tasks = ['a', 'b', 'c', 'd', 'e', 'f'].map(task);
    render(<TaskList tasks={tasks} moreLink={<a href="#tasks">All 6 tasks</a>} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(5);
    expect(buttons.map((b) => b.className.includes('bg-action'))).toEqual([true, false, false, false, false]);
    expect(screen.getByRole('link', { name: 'All 6 tasks' })).toBeTruthy();
  });
});
