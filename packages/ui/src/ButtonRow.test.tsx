import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { Button } from './Button.tsx';
import { ButtonRow } from './ButtonRow.tsx';
import { Dialog, DialogFooter } from './Dialog.tsx';
import { FormFooter } from './FormFooter.tsx';

// Named back to front on purpose: the row places them, not the caller's source order.
const slots = {
  main: <Button variant="primary">Save</Button>,
  secondary: <Button>Save draft</Button>,
  cancel: <Button variant="ghost">Cancel</Button>,
};
const names = () => screen.getAllByRole('button').map((b) => b.textContent);
const rowOf = (name: string) => screen.getByRole('button', { name }).parentElement;

async function tabs(expected: string[]) {
  for (const name of expected) {
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name }));
  }
}

// SAFETY: mutation check: ButtonRow drawing {main} before {cancel} -> all of these but the empty-row test failed
describe('ButtonRow (AIV-P2-243)', () => {
  it('draws Cancel, secondary, main, right-aligned, and Tab follows that order', async () => {
    const { container } = render(<ButtonRow {...slots} />);
    expect(names()).toEqual(['Cancel', 'Save draft', 'Save']);
    // Wraps in the same order on a narrow window: no reversing and no CSS `order`.
    expect(container.firstElementChild?.className.split(' ')).toEqual([
      'flex',
      'flex-wrap',
      'items-center',
      'justify-end',
      'gap-2',
    ]);
    await tabs(['Cancel', 'Save draft', 'Save']);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('keeps a destructive action at the far left', () => {
    render(<ButtonRow {...slots} start={<Button variant="destructive">Archive</Button>} />);
    expect(names()).toEqual(['Archive', 'Cancel', 'Save draft', 'Save']);
    expect(rowOf('Archive')?.className.split(' ')).toContain('me-auto');
  });

  it('leaves no gap for a slot that is not there', () => {
    const { container } = render(<ButtonRow main={<Button>Close</Button>} cancel={false} />);
    expect(container.firstElementChild?.children).toHaveLength(1);
  });

  it('is what DialogFooter draws, with a failed save above the buttons', async () => {
    render(
      <Dialog title="Meeting link" closeLabel="Close" open>
        <DialogFooter {...slots}>
          <p role="alert">Nothing was saved.</p>
        </DialogFooter>
      </Dialog>,
    );
    expect(names().slice(0, 3)).toEqual(['Cancel', 'Save draft', 'Save']);
    const row = rowOf('Save');
    expect(row?.className.split(' ')).toContain('justify-end');
    expect(screen.getByRole('alert').nextElementSibling).toBe(row);
    screen.getByRole('button', { name: 'Cancel' }).focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save draft' }));
  });

  it('is what FormFooter draws', async () => {
    render(<FormFooter {...slots} />);
    expect(names()).toEqual(['Cancel', 'Save draft', 'Save']);
    expect(rowOf('Save')?.className.split(' ')).toContain('justify-end');
    await tabs(['Cancel', 'Save draft', 'Save']);
  });
});
