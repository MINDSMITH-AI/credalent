import { act, cleanup, createEvent, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { contrast, resolveColour, type Theme } from '../test/theme.ts';
import { AssistantDrawer } from './AssistantDrawer.tsx';
import { Button } from './Button.tsx';
import { Checkbox } from './Checkbox.tsx';
import { IconButton } from './IconButton.tsx';
import { PreviewBanner, PreviewConfirmCard, SuccessBanner, type PreviewConfirmProps } from './PreviewConfirm.tsx';
import { tap } from './testing.ts';

const labels = {
  confirmLabel: 'Confirm move',
  pendingLabel: 'Moving…',
  editLabel: 'Edit',
  cancelLabel: 'Cancel',
  errorMessage: 'That did not go through. Nothing was changed.',
};

function MoveSara(props: Partial<PreviewConfirmProps>) {
  const [open, setOpen] = useState(false);
  return (
    <PreviewConfirmCard
      {...labels}
      title="Preview: move Sara Al Qahtani to Round 2"
      consequence="Sara gets an interview invitation for Round 2."
      closeLabel="Close"
      trigger={<Button>Move to Round 2</Button>}
      open={open}
      onOpenChange={setOpen}
      onConfirm={() => {}}
      onEdit={() => {}}
      onCancel={() => {}}
      {...props}
    >
      <dl>
        <dt>Current</dt>
        <dd>Round 1 complete</dd>
        <dt>Proposed</dt>
        <dd>Round 2 interview</dd>
      </dl>
    </PreviewConfirmCard>
  );
}

async function openPreview(props: Partial<PreviewConfirmProps> = {}) {
  render(<MoveSara {...props} />);
  const trigger = screen.getByRole('button', { name: 'Move to Round 2' });
  await userEvent.click(trigger);
  return { trigger, dialog: screen.getByRole('dialog', { name: 'Preview: move Sara Al Qahtani to Round 2' }) };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function Reused() {
  const [open, setOpen] = useState(false);
  return (
    <PreviewConfirmCard
      {...labels}
      title="Preview: move Sara Al Qahtani to Round 2"
      closeLabel="Close"
      trigger={<Button>Move to Round 2</Button>}
      open={open}
      onOpenChange={setOpen}
      onConfirm={async () => setOpen(false)}
      onCancel={() => {}}
    />
  );
}

function Records() {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <h3 ref={heading} tabIndex={-1}>
        Decision
      </h3>
      {!done && (
        <PreviewConfirmCard
          {...labels}
          title="Preview: record 1 decision"
          closeLabel="Close"
          trigger={<Button>Record decisions</Button>}
          open={open}
          onOpenChange={setOpen}
          doneFocusRef={heading}
          onConfirm={async () => {
            setOpen(false);
            setDone(true);
          }}
          onCancel={() => {}}
        />
      )}
    </>
  );
}

function Programmatic() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Send evidence requests</Button>
      <PreviewConfirmCard
        {...labels}
        title="Preview: evidence request to 3 people"
        closeLabel="Close"
        open={open}
        onOpenChange={setOpen}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          screen.getByRole('button', { name: 'Send evidence requests' }).focus();
        }}
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    </>
  );
}

const buttonOrder = (root: HTMLElement) =>
  within(root)
    .getAllByRole('button')
    .map((b) => b.textContent)
    .filter((t) => ['Confirm move', 'Edit', 'Cancel'].includes(t ?? ''));

describe('PreviewConfirmCard', () => {
  it('Scenario: The preview shows the change and waits', async () => {
    const onConfirm = vi.fn();
    const { dialog } = await openPreview({ onConfirm });
    for (const text of ['Round 1 complete', 'Round 2 interview']) {
      expect(dialog.textContent).toContain(text);
    }
    for (const name of ['Confirm move', 'Edit', 'Cancel']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: put Confirm in the cancel slot and Cancel in the main slot -> this test failed
  it('Scenario: Buttons read Cancel, then Edit, then the action, right-aligned, in the dialog and the banner', async () => {
    const { dialog } = await openPreview();
    expect(buttonOrder(dialog)).toEqual(['Cancel', 'Edit', 'Confirm move']);
    const row = screen.getByRole('button', { name: 'Confirm move' }).parentElement;
    expect(row?.className.split(' ')).toContain('justify-end');
    const { container } = render(
      <PreviewBanner {...labels} title="Preview" onConfirm={() => {}} onEdit={() => {}} onCancel={() => {}} />,
    );
    expect(buttonOrder(container)).toEqual(['Cancel', 'Edit', 'Confirm move']);
  });

  // SAFETY: mutation check: dropped onOpenAutoFocus -> this test failed (focus went to Confirm move)
  it('opens with focus on Cancel, never on Confirm', async () => {
    await openPreview();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  // SAFETY: mutation check: removed `if (busy.current) return;` -> this test failed (onConfirm called twice)
  it('Scenario: Only Confirm applies the change, once', async () => {
    const run = deferred();
    const onConfirm = vi.fn(() => run.promise);
    await openPreview({ onConfirm });
    const confirm = screen.getByRole('button', { name: 'Confirm move' });
    // Two clicks in the same tick: React has not re-rendered between them, so only the ref guard can stop the second.
    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(confirm.textContent).toBe('Moving…');
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    // Stays focusable while pending: disabling the focused button would drop focus to <body>, outside the dialog.
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    await act(async () => run.resolve());
    await userEvent.click(confirm); // still cannot be sent twice after success
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  // AIV-P1-172: a confirm that tried nothing (a required reason left empty) leaves the card ready, with no error.
  it('a confirm that resolves to false is ready again at once and shows no error', async () => {
    const onConfirm = vi.fn(async () => false);
    await openPreview({ onConfirm });
    const confirm = screen.getByRole('button', { name: 'Confirm move' });
    await userEvent.click(confirm);
    expect(confirm.textContent).toBe('Confirm move');
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('keeps Confirm disabled while confirmDisabled is set', async () => {
    const onConfirm = vi.fn();
    await openPreview({ onConfirm, confirmDisabled: true });
    const confirm = screen.getByRole('button', { name: 'Confirm move' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await userEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('Scenario: Cancel changes nothing', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { trigger } = await openPreview({ onConfirm, onCancel });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it('Edit emits onEdit only', async () => {
    const onConfirm = vi.fn();
    const onEdit = vi.fn();
    await openPreview({ onConfirm, onEdit });
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed busy.current = false in the catch -> this test failed (retry ignored)
  it('Scenario: A failed confirm keeps the preview open', async () => {
    const onConfirm = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(undefined);
    await openPreview({ onConfirm });
    await userEvent.click(screen.getByRole('button', { name: 'Confirm move' }));
    expect(screen.getByRole('alert').textContent).toBe('That did not go through. Nothing was changed.');
    expect(screen.getByRole('dialog')).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Confirm move' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    expect(document.activeElement).toBe(confirm); // the person keeps their place
    await userEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Scenario: Keyboard and screen readers (dialog): Tab reaches Confirm, Escape cancels', async () => {
    const onCancel = vi.fn();
    const { trigger } = await openPreview({ onCancel });
    await userEvent.tab({ shift: true });
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirm move' }));
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  // SAFETY: mutation check: removed the pending check in requestClose -> this test failed (dialog closed)
  // SAFETY: mutation check: dropped closeDisabled={state.pending} -> this test failed (close button enabled)
  it('does not close or cancel while the change is being applied', async () => {
    const onCancel = vi.fn();
    await openPreview({ onCancel, onConfirm: () => new Promise(() => {}) });
    await userEvent.click(screen.getByRole('button', { name: 'Confirm move' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onCancel).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Close' }) as HTMLButtonElement).disabled).toBe(true);
  });

  // AIV-P1-787: the opener is gone with the recorded change, so focus would fall to the page.
  it('moves focus to doneFocusRef after a confirm, and back to the opener after Cancel', async () => {
    render(<Records />);
    const trigger = screen.getByRole('button', { name: 'Record decisions' });
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm move' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Decision' })));
  });

  // SAFETY: mutation check: removed the reopen state reset -> this test failed (Cancel disabled on reopen)
  // SAFETY: mutation check: removed rearm() in onOpenAutoFocus -> this test failed (second Confirm ignored)
  it('starts fresh when a reused card opens again after a successful confirm', async () => {
    render(<Reused />);
    const trigger = screen.getByRole('button', { name: 'Move to Round 2' });
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm move' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(trigger);
    const cancel = screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement;
    expect(screen.getByRole('button', { name: 'Confirm move' }).getAttribute('aria-busy')).toBeNull();
    expect(cancel.disabled).toBe(false);
    expect(document.activeElement).toBe(cancel);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(trigger); // and a new change can be confirmed: the guard is re-armed
    await userEvent.click(screen.getByRole('button', { name: 'Confirm move' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // SAFETY: mutation check: dropped the onCloseAutoFocus pass-through -> this test failed (focus lost)
  it('returns focus through onCloseAutoFocus when opened without a trigger', async () => {
    render(<Programmatic />);
    const opener = screen.getByRole('button', { name: 'Send evidence requests' });
    await userEvent.click(opener);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

function Bulk(props: Partial<PreviewConfirmProps> & { level?: 2 | 3 }) {
  return (
    <PreviewBanner
      {...labels}
      confirmLabel="Send 3 requests"
      pendingLabel="Sending…"
      title="Preview: evidence request to 3 people"
      onConfirm={() => {}}
      onCancel={() => {}}
      {...props}
    >
      <p>Not sent yet</p>
      <Checkbox label="Send a follow-up after 5 days" />
    </PreviewBanner>
  );
}

describe('PreviewBanner', () => {
  it('Scenario: Keyboard and screen readers (inline): a labelled region, Confirm by Tab, Escape cancels', async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<Bulk onCancel={onCancel} onConfirm={onConfirm} />);
    const region = screen.getByRole('region', { name: 'Preview: evidence request to 3 people' });
    expect(region.textContent).toContain('Not sent yet');
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull(); // no onEdit, no Edit
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Send 3 requests' }));
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('a secondary action sits between Cancel and Confirm, and keyboard order follows it', async () => {
    render(<Bulk secondaryAction={<a href="#portal">See what they will see</a>} />);
    const region = screen.getByRole('region', { name: 'Preview: evidence request to 3 people' });
    const order = [...region.querySelectorAll('button, a')].map((e) => e.textContent);
    expect(order).toEqual(['Cancel', 'See what they will see', 'Send 3 requests']);
    screen.getByRole('button', { name: 'Cancel' }).focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'See what they will see' }));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Send 3 requests' }));
  });

  it('an assistant proposal carries the violet "Suggested by Credalent" chip and no footer sentence (AIV-P1-463)', () => {
    render(<Bulk suggestedLabel="Suggested by Credalent" />);
    const chip = screen.getByText('Suggested by Credalent');
    expect(chip.className).toContain('bg-ai-bg');
    expect(chip.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(screen.queryByText('Nothing changes until you confirm.')).toBeNull();
    cleanup();
    render(<Bulk />);
    expect(screen.queryByText('Suggested by Credalent')).toBeNull();
  });

  it('its title is an h3, or an h2 when the page has no h2 above it', () => {
    render(<Bulk />);
    expect(screen.getByRole('heading', { level: 3, name: 'Preview: evidence request to 3 people' })).toBeTruthy();
    cleanup();
    render(<Bulk level={2} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Preview: evidence request to 3 people' })).toBeTruthy();
  });

  // SAFETY: mutation check: removed e.stopPropagation() -> this test failed (Escape reached the document)
  it('one Escape cancels the banner and does not reach a layer around it', async () => {
    const onCancel = vi.fn();
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    render(<Bulk onCancel={onCancel} />);
    screen.getByRole('button', { name: 'Send 3 requests' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
    document.removeEventListener('keydown', outer);
  });
});

// An opener that stays on the page, and a preview whose field takes focus on mount, as EvidenceRequestPreview does.
function Opened({ onConfirm = () => {}, replaced = false }: { onConfirm?: () => unknown; replaced?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {!(replaced && open) && <Button onClick={() => setOpen(true)}>Request evidence</Button>}
      {open && (
        <PreviewBanner
          {...labels}
          confirmLabel="Send 3 requests"
          pendingLabel="Sending…"
          title="Preview: evidence request to 3 people"
          onConfirm={onConfirm}
          onCancel={() => setOpen(false)}
        >
          <textarea aria-label="Message" ref={(el) => el?.focus()} />
        </PreviewBanner>
      )}
    </>
  );
}

async function openByKeyboard(props: Parameters<typeof Opened>[0] = {}) {
  render(<Opened {...props} />);
  const opener = screen.getByRole('button', { name: 'Request evidence' });
  opener.focus();
  await userEvent.keyboard('{Enter}');
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Message' }));
  return opener;
}

describe('PreviewBanner: Cancel and Escape return focus to the opener (AIV-P1-168)', () => {
  // SAFETY: mutation check: dropped `|| e.defaultPrevented` from PreviewBanner's Escape handler -> this test failed
  // (the Escape that hid the tooltip discarded the drafts)
  it('in a preview, an Escape that hides it keeps the preview; the next Escape cancels it (AIV-P2-142)', async () => {
    const onCancel = vi.fn();
    render(
      <PreviewBanner
        title="Views drafted by AI"
        confirmLabel="Confirm all"
        pendingLabel="Confirming"
        cancelLabel="Discard"
        errorMessage="That did not go through."
        onConfirm={() => undefined}
        onCancel={onCancel}
      >
        <IconButton label="Edit your view" icon="✎" />
      </PreviewBanner>,
    );
    screen.getByRole('button', { name: 'Edit your view' }).focus();
    await screen.findByRole('tooltip');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: removed `opener.focus()` from PreviewBanner's cancel -> this test and the Escape one failed (focus on <body>)
  it('Cancel by keyboard returns focus to the opener', async () => {
    const opener = await openByKeyboard();
    screen.getByRole('button', { name: 'Cancel' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('Escape from the field inside returns focus to the opener', async () => {
    const opener = await openByKeyboard();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('Escape while confirming does nothing: the preview stays open and focus stays where it was', async () => {
    await openByKeyboard({ onConfirm: () => new Promise(() => {}) });
    const confirm = screen.getByRole('button', { name: 'Send 3 requests' });
    confirm.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('region', { name: 'Preview: evidence request to 3 people' })).toBeTruthy();
    expect(document.activeElement).toBe(confirm);
  });

  it('an opener no longer on the page is skipped without throwing', async () => {
    await openByKeyboard({ replaced: true });
    expect(screen.queryByRole('button', { name: 'Request evidence' })).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getByRole('button', { name: 'Request evidence' })).toBeTruthy(); // the caller mounts a new one
  });
});

describe('SuccessBanner', () => {
  it('stays mounted as one status region and swaps in the message, so it is announced', () => {
    const { rerender } = render(<SuccessBanner />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    rerender(<SuccessBanner>3 evidence requests sent.</SuccessBanner>);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('3 evidence requests sent.');
    expect(status.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
  });

  // AIV-P1-165 "No empty success box": two `{condition && message}` children arrive as [false, false].
  it('draws no box while every child is a condition that did not hold', () => {
    const done = false as boolean;
    render(
      <SuccessBanner>
        {done && 'Approved.'}
        {done && 'Sent.'}
      </SuccessBanner>,
    );
    const status = screen.getByRole('status');
    // Out of the layout flow, so an empty region adds no flex gap (AIV-P1-497), but still announced when it fills.
    expect(status.className).toBe('sr-only');
    expect(status.childElementCount).toBe(0);
  });
});

function Drawer({ onAsk = () => {} }: { onAsk?: (q: string) => void }) {
  return (
    <>
      <p>Ranking for Senior AI Engineer</p>
      <AssistantDrawer
        title="Credalent assistant"
        context="Context: Senior AI Engineer, 64 candidates"
        inputLabel="Ask about what is on this page"
        askLabel="Ask"
        closeLabel="Close assistant"
        onAsk={onAsk}
        trigger={<Button>Ask Credalent</Button>}
      >
        <Button>Who has the strongest evidence for evaluation?</Button>
      </AssistantDrawer>
    </>
  );
}

describe('AssistantDrawer', () => {
  it('Scenario: The assistant drawer frame', async () => {
    render(<Drawer />);
    await userEvent.click(screen.getByRole('button', { name: 'Ask Credalent' }));
    const drawer = screen.getByRole('dialog', { name: 'Credalent assistant' });
    expect(screen.getByText('Context: Senior AI Engineer, 64 candidates').id).toBe(
      drawer.getAttribute('aria-describedby'),
    );
    expect(screen.getByRole('textbox', { name: 'Ask about what is on this page' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeTruthy();
    expect(drawer.textContent).toContain('Who has the strongest evidence for evaluation?');
  });

  // SAFETY: mutation check: removed bg-ai-bg from the header -> this test failed
  it('draws its header and suggestions in violet, leaves the reading area on the raised surface, and asks a suggestion', async () => {
    const asked: string[] = [];
    render(
      <AssistantDrawer
        title="Credalent assistant"
        context="Context: My desk"
        inputLabel="Ask about what is on this page"
        askLabel="Ask"
        closeLabel="Close assistant"
        onAsk={(q) => asked.push(q)}
        open
        suggestions={{ title: 'Suggested from this page', questions: ['What needs me today?'] }}
      />,
    );
    const violet = ['bg-ai-bg', 'border-ai-border', 'text-ai-text'];
    const header = screen.getByText('Credalent assistant').parentElement;
    expect(header?.className.split(' ')).toEqual(expect.arrayContaining(violet.slice(0, 2)));
    expect(screen.getByText('Credalent assistant').className).toContain('text-ai-text');
    const suggestion = screen.getByRole('button', { name: 'What needs me today?' });
    expect(suggestion.className.split(' ')).toEqual(expect.arrayContaining(violet));
    expect(screen.getByRole('dialog').className).toContain('bg-surface-raised');
    await userEvent.click(suggestion);
    expect(asked).toEqual(['What needs me today?']);
  });

  // SAFETY: mutation check: modal={false} -> modal -> this test failed (page hidden from assistive tech)
  // SAFETY: mutation check: removed onInteractOutside preventDefault -> this test failed (page click closed it)
  it('is non-modal: the page stays available, Escape closes and focus returns to the opener', async () => {
    render(<Drawer />);
    const trigger = screen.getByRole('button', { name: 'Ask Credalent' });
    await userEvent.click(trigger);
    expect(screen.getByRole('dialog').getAttribute('aria-modal')).toBeNull();
    expect(screen.getByText('Ranking for Senior AI Engineer').closest('[aria-hidden="true"]')).toBeNull();
    await userEvent.click(screen.getByText('Ranking for Senior AI Engineer'));
    expect(screen.getByRole('dialog')).toBeTruthy(); // working on the page does not dismiss it
    screen.getByRole('textbox').focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  // SAFETY: mutation check: removed onOpenAutoFocus -> this test failed (focus went to Close assistant)
  it('Scenario: Opening the drawer focuses the question field', async () => {
    render(<Drawer />);
    await userEvent.click(screen.getByRole('button', { name: 'Ask Credalent' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Ask about what is on this page' }));
  });

  // SAFETY: mutation check: removed the re-entry onClick -> this test failed (the drawer closed)
  it('pressing the opener again takes focus back into the open drawer instead of closing it', async () => {
    render(<Drawer />);
    const trigger = screen.getByRole('button', { name: 'Ask Credalent' });
    await userEvent.click(trigger);
    await userEvent.click(trigger);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Ask about what is on this page' }));
  });

  // SAFETY: mutation check: removed the onKeyDown edge handler -> this test failed (Tab looped to Close assistant)
  it('Scenario: Desktop: Tab off either end of the drawer goes to the opener and the drawer stays open', async () => {
    render(<Drawer />);
    const trigger = screen.getByRole('button', { name: 'Ask Credalent' });
    await userEvent.click(trigger);
    await userEvent.tab(); // question field -> Ask, the drawer's last control
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ask' }));
    await userEvent.tab();
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByRole('dialog')).toBeTruthy();
    screen.getByRole('button', { name: 'Close assistant' }).focus();
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(trigger);
  });

  // SAFETY: mutation check: hard-coded modal={false} -> this test failed (page not hidden)
  it('Scenario: Phone: the drawer is modal while it covers the page', async () => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: true,
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      render(<Drawer />);
      await userEvent.click(screen.getByRole('button', { name: 'Ask Credalent' }));
      expect(screen.getByText('Ranking for Senior AI Engineer').closest('[aria-hidden="true"]')).toBeTruthy();
      await userEvent.tab(); // question field -> Ask
      await userEvent.tab(); // trapped: back to the drawer's first control, never the opener
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close assistant' }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends the trimmed question and ignores an empty one', async () => {
    const onAsk = vi.fn();
    render(<Drawer onAsk={onAsk} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ask Credalent' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(onAsk).not.toHaveBeenCalled();
    const input = screen.getByRole('textbox', { name: 'Ask about what is on this page' });
    await userEvent.type(input, '  Why is Sara ranked first?  {Enter}');
    expect(onAsk).toHaveBeenCalledWith('Why is Sara ranked first?');
    expect((input as HTMLInputElement).value).toBe('');
  });
});

// The error and success banners carry meaning in colour (with an icon and words), so their text must read.
describe.each<Theme>(['light', 'dark'])('banner contrast in %s', (theme) => {
  it.each([
    ['text-err-text', 'bg-err-bg'],
    ['text-ok-text', 'bg-ok-bg'],
  ])('%s on %s is at least 4.5:1', (fg, bg) => {
    const ratio = contrast(resolveColour(fg, theme) ?? '', resolveColour(bg, theme) ?? '');
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

// AIV-P1-767: one button previews, then applies. The preview here answers at once, the worst case.
function PreviewThenApply({ apply, banner }: { apply: () => unknown; banner?: boolean }) {
  const [previewed, setPreviewed] = useState(false);
  const props = {
    ...labels,
    title: 'Preview: move Sara Al Qahtani to Round 2',
    confirmLabel: previewed ? 'Confirm move' : 'Preview',
    onConfirm: () => {
      if (previewed) return apply();
      setPreviewed(true);
      return false;
    },
    onCancel: () => {},
  };
  return banner ? (
    <PreviewBanner {...props} />
  ) : (
    <PreviewConfirmCard {...props} open onOpenChange={() => {}} closeLabel="Close" />
  );
}

const pointer = (type: 'pointerDown' | 'pointerCancel', target: Element, isPrimary = true, pointerId = 1) => {
  const event = createEvent[type](target);
  Object.defineProperties(event, {
    pointerType: { value: 'touch' },
    isPrimary: { value: isPrimary },
    pointerId: { value: pointerId },
  });
  fireEvent(target, event);
};

describe('One gesture previews and applies nothing', () => {
  // The last tap is remembered for the whole page: each case starts long after the one before.
  let at = 0;
  let clock: MockInstance | undefined;
  beforeEach(() => {
    at += 100_000;
    let ticks = 0;
    clock = vi.spyOn(Event.prototype, 'timeStamp', 'get').mockImplementation(() => at + ticks++);
  });
  afterEach(() => clock?.mockRestore());

  const gestures: [string, (button: HTMLElement) => unknown][] = [
    ['a double click', (button) => userEvent.dblClick(button)],
    ['a triple click', (button) => userEvent.tripleClick(button)],
    // Chromium counts a double tap's second click as 2.
    ['a double tap', (button) => userEvent.pointer({ keys: '[TouchA][TouchA]', target: button })],
    // WebKit does not.
    [
      'a double tap that both count as one click',
      async (button) => {
        await tap(button);
        await tap(button);
      },
    ],
    [
      'a double tap with a pen',
      async (button) => {
        await tap(button, 'pen');
        await tap(button, 'pen');
      },
    ],
    ['a held Enter', (button) => (button.focus(), userEvent.keyboard('{Enter>5/}'))],
    // A held Space cannot fail on its own: a button clicks once, when the key is let go. Kept to say it was tried.
    ['a held Space', (button) => (button.focus(), userEvent.keyboard('[Space>5/]'))],
  ];

  // SAFETY: mutation check: `detail > 1` no longer ignored -> the double and triple click cases failed
  // SAFETY: mutation check: a repeated keydown no longer prevented -> the held Enter case failed
  // SAFETY: mutation check: the touch window removed -> the WebKit double tap case failed
  // SAFETY: mutation check: mouse and keyboard presses timed like taps -> the deliberate later click and the failure retry cases failed
  // SAFETY: mutation check: `pointercancel` not undone -> the scroll case failed
  // SAFETY: mutation check: any pointer's cancel undid the record -> the other pointer's cancel case failed
  // SAFETY: mutation check: a second finger recorded -> the second finger case failed
  // SAFETY: mutation check: the click's own tap not checked -> the click that no tap led to failed
  // SAFETY: mutation check: a pen counted as a mouse -> the pen case failed
  // SAFETY: mutation check: the tap memory kept in each card (as first written) -> both "replaces it" cases failed
  describe.each([
    ['dialog', false],
    ['banner', true],
  ])('in the %s', (_, banner) => {
    it.each(gestures)('%s shows the preview and applies nothing', async (_gesture, gesture) => {
      const apply = vi.fn();
      render(<PreviewThenApply apply={apply} banner={banner} />);
      await gesture(screen.getByRole('button', { name: 'Preview' }));
      expect(screen.getByRole('button', { name: 'Confirm move' })).toBeTruthy();
      expect(apply).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['another click', (button: HTMLElement) => userEvent.click(button)],
    ['Enter', (button: HTMLElement) => (button.focus(), userEvent.keyboard('{Enter}'))],
    ['Space', (button: HTMLElement) => (button.focus(), userEvent.keyboard('[Space]'))],
  ])('a deliberate later press applies once: %s', async (_, press) => {
    const apply = vi.fn();
    render(<PreviewThenApply apply={apply} />);
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const confirm = screen.getByRole('button', { name: 'Confirm move' });
    await press(confirm);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('a later tap applies: only a tap within half a second of the last belongs to it', async () => {
    const apply = vi.fn();
    let now = at;
    clock?.mockImplementation(() => now);
    render(<PreviewThenApply apply={apply} />);
    await tap(screen.getByRole('button', { name: 'Preview' }));
    now += 499;
    await tap(screen.getByRole('button', { name: 'Confirm move' }));
    expect(apply).not.toHaveBeenCalled();
    now += 500;
    await tap(screen.getByRole('button', { name: 'Confirm move' }));
    expect(apply).toHaveBeenCalledTimes(1);
  });

  // "Copy link" is replaced by "I sent it", and a button outside any card opens one: the tap before is still counted.
  it.each([
    ['another card', (next: () => void) => <MoveSaraBanner onConfirm={next} />],
    [
      'a button outside a card',
      (next: () => void) => (
        <button type="button" onClick={next}>
          Confirm move
        </button>
      ),
    ],
  ])('a double tap that starts on %s does not confirm the card that replaces it', async (_, first) => {
    const apply = vi.fn();
    function Replaced() {
      const [next, setNext] = useState(false);
      return next ? <MoveSaraBanner key="next" onConfirm={apply} /> : first(() => setNext(true));
    }
    render(<Replaced />);
    await tap(screen.getByRole('button', { name: 'Confirm move' }));
    await tap(screen.getByRole('button', { name: 'Confirm move' }));
    expect(apply).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a scroll',
      (page: Element) => {
        pointer('pointerDown', page);
        pointer('pointerCancel', page);
      },
    ],
    ['a second finger', (page: Element) => pointer('pointerDown', page, false)],
  ])('%s is no tap: the press just after it applies', async (_, touch) => {
    const apply = vi.fn();
    let now = at;
    clock?.mockImplementation(() => now);
    render(<PreviewThenApply apply={apply} />);
    await tap(screen.getByRole('button', { name: 'Preview' }));
    now += 1000;
    touch(document.body);
    now += 100;
    await tap(screen.getByRole('button', { name: 'Confirm move' }));
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("another pointer's cancel forgets nothing: a palm lifted after the finger landed", async () => {
    const apply = vi.fn();
    let now = at;
    clock?.mockImplementation(() => now);
    render(<PreviewThenApply apply={apply} />);
    await tap(screen.getByRole('button', { name: 'Preview' }));
    now += 1000;
    pointer('pointerDown', document.body);
    pointer('pointerCancel', document.body, true, 2);
    now += 100;
    await tap(screen.getByRole('button', { name: 'Confirm move' }));
    expect(apply).not.toHaveBeenCalled();
  });

  it('a click that no tap led to is never held back', async () => {
    const apply = vi.fn();
    let now = at;
    clock?.mockImplementation(() => now);
    render(<PreviewThenApply apply={apply} />);
    await tap(screen.getByRole('button', { name: 'Preview' }));
    now += 100;
    pointer('pointerDown', document.body);
    now += 1000;
    fireEvent.click(screen.getByRole('button', { name: 'Confirm move' }), { detail: 1 });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('the keyboard stays on the button through the preview', async () => {
    const apply = vi.fn();
    render(<PreviewThenApply apply={apply} />);
    screen.getByRole('button', { name: 'Preview' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confirm move' }));
    await userEvent.keyboard('{Enter}');
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('after a failure, one press tries again, by click or by tap', async () => {
    for (const press of [(button: HTMLElement) => userEvent.click(button), tap]) {
      const apply = vi.fn().mockRejectedValueOnce(new Error('no'));
      render(<MoveSaraBanner onConfirm={apply} />);
      await userEvent.click(screen.getByRole('button', { name: 'Confirm move' }));
      await screen.findByRole('alert');
      await press(screen.getByRole('button', { name: 'Confirm move' }));
      expect(apply).toHaveBeenCalledTimes(2);
      cleanup();
    }
  });
});

const MoveSaraBanner = ({ onConfirm }: { onConfirm: () => unknown }) => (
  <PreviewBanner {...labels} title="Preview: move Sara" onConfirm={onConfirm} onCancel={() => {}} />
);
