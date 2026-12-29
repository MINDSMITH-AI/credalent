import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button.tsx';
import { Dialog, DialogClose, DialogFooter } from './Dialog.tsx';
import { Input } from './Field.tsx';
import { doublePresses, tap } from './testing.ts';

function EditRubric() {
  return (
    <Dialog
      title="Edit rubric"
      description="Nothing changes until you confirm."
      closeLabel="Close"
      trigger={<Button>Edit rubric</Button>}
    >
      <DialogClose asChild>
        <Button>Cancel</Button>
      </DialogClose>
    </Dialog>
  );
}

function FromState() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Meeting link</Button>
      <Dialog open={open} onOpenChange={setOpen} title="Meeting link" closeLabel="Close" />
    </>
  );
}

describe('Dialog', () => {
  it('opens from its trigger, takes focus, and returns it on Escape', async () => {
    render(<EditRubric />);
    const trigger = screen.getByRole('button', { name: 'Edit rubric' });
    await userEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Edit rubric' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(screen.getByText('Nothing changes until you confirm.').id).toBe(dialog.getAttribute('aria-describedby'));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes from its labelled close button and from a DialogClose', async () => {
    render(<EditRubric />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit rubric' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Edit rubric' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // Every element that moves has its transition switched off under prefers-reduced-motion (motion-reduce:).
  // SAFETY: mutation check: removed motion-reduce:transition-none from the dialog content -> failed
  it('Scenario: Reduced motion turns transitions off', async () => {
    render(<EditRubric />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit rubric' }));
    const moving = [...document.body.querySelectorAll<HTMLElement>('[class*="transition"], [class*="animate-"]')];
    expect(moving.length).toBeGreaterThanOrEqual(3); // overlay, content, close button
    for (const el of moving) {
      const classes = el.className.split(' ');
      if (classes.some((c) => c.startsWith('transition'))) expect(classes).toContain('motion-reduce:transition-none');
      if (classes.some((c) => c.startsWith('animate-'))) expect(classes).toContain('motion-reduce:animate-none');
      expect(classes.filter((c) => c.startsWith('duration-'))).toEqual(['duration-motion']);
    }
  });

  it('scrolls tall content inside a panel capped at the viewport', async () => {
    render(<EditRubric />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit rubric' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.className.split(' ')).toEqual(expect.arrayContaining(['max-h-full', 'overflow-y-auto']));
    expect(dialog.parentElement?.className.split(' ')).toEqual(expect.arrayContaining(['fixed', 'inset-4']));
  });

  // SAFETY: mutation check: removed max-sm:items-end and the padding classes -> this test failed
  it('pads 32 px and, under 640 px, is a bottom sheet with rounded top corners; side panels are not', async () => {
    render(
      <Dialog title="Edit rubric" description="Why" closeLabel="Close" trigger={<Button>Open</Button>}>
        <Button>Body</Button>
        <DialogFooter>
          <Button>Save</Button>
        </DialogFooter>
      </Dialog>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog');
    const sheet = dialog.parentElement?.className.split(' ');
    expect(sheet).toEqual(expect.arrayContaining(['max-sm:inset-x-0', 'max-sm:bottom-0', 'max-sm:items-end']));
    expect(dialog.className.split(' ')).toEqual(
      expect.arrayContaining(['max-sm:max-w-none', 'max-sm:rounded-b-none', 'overflow-y-auto']),
    );
    expect(screen.getByRole('heading', { name: 'Edit rubric' }).className).toContain('ps-8');
    expect(dialog.querySelector('[data-dialog-body]')?.className).toContain('px-8');
    expect(dialog.querySelector('[data-dialog-footer]')?.className).toContain('px-8');
    // AIV-P1-690: the one shared width, 720 px.
    expect(dialog.className.split(' ')).toContain('max-w-180');
  });

  it('as a side panel fills the height at the inline end, and returns focus on Escape', async () => {
    render(<Dialog side title="Round 1" closeLabel="Close" trigger={<Button>Open</Button>} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const frame = screen.getByRole('dialog').parentElement?.className.split(' ');
    expect(frame).toEqual(expect.arrayContaining(['inset-0', 'justify-end']));
    expect(frame).not.toContain('items-center'); // stretched to the full height
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open' }));
  });

  it('opened from state, with no trigger, returns focus to what opened it', async () => {
    render(<FromState />);
    const opener = screen.getByRole('button', { name: 'Meeting link' });
    await userEvent.click(opener);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  // SAFETY: mutation check: dropped the onOpenAutoFocus pass-through -> failed (focus went to the Note input)
  it('lets a screen choose initial focus, focus return and Escape handling', async () => {
    const onEscapeKeyDown = vi.fn();
    const onCloseAutoFocus = vi.fn();
    render(
      <>
        <Button>Back to list</Button>
        <Dialog
          defaultOpen
          title="Withdraw request"
          closeLabel="Close"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            screen.getByRole('button', { name: 'Keep request' }).focus();
          }}
          onEscapeKeyDown={onEscapeKeyDown}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            onCloseAutoFocus();
          }}
        >
          <Input aria-label="Note" />
          <Button>Keep request</Button>
        </Dialog>
      </>,
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep request' }));
    await userEvent.keyboard('{Escape}');
    expect(onEscapeKeyDown).toHaveBeenCalled();
    expect(onCloseAutoFocus).toHaveBeenCalled();
  });
});

const close = () => screen.getByRole('button', { name: 'Close' });

// SAFETY: mutation check: `onePress` taken off the close button -> both cases failed
it.each(doublePresses)(
  'a %s on the opener, landing on the close button, leaves the dialog open',
  async (_, gesture) => {
    render(<Dialog title="Disconnect Claude?" closeLabel="Close" trigger={<Button>Open</Button>} />);
    await gesture(screen.getByRole('button', { name: 'Open' }), close);
    expect(screen.getByRole('dialog')).toBeTruthy();
    // A later, separate press.
    await tap(close(), 'mouse');
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);

it('Escape still closes at once after a tap opened the dialog', async () => {
  render(<Dialog title="Disconnect Claude?" closeLabel="Close" trigger={<Button>Open</Button>} />);
  await tap(screen.getByRole('button', { name: 'Open' }));
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
});
