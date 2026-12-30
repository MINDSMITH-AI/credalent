import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button.tsx';
import { Card } from './Card.tsx';
import { IconButton } from './IconButton.tsx';
import { Toast, ToastProvider } from './Toast.tsx';
import { Tooltip } from './Tooltip.tsx';

describe('Toast', () => {
  it('shows its title and description and closes from its labelled button', async () => {
    const onOpenChange = vi.fn();
    render(
      <ToastProvider toastLabel="Notification" regionLabel="Notifications">
        <Toast
          open
          title="Rubric approved"
          description="Ranking will refresh."
          closeLabel="Dismiss"
          onOpenChange={onOpenChange}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeTruthy();
    expect(screen.getAllByText('Rubric approved').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('Toast tones (AIV-P2-247)', () => {
  it.each(['info', 'ok', 'warn', 'err'] as const)(
    '%s: its colours travel with an icon and a word, and its action closes it',
    async (tone) => {
      const onOpenChange = vi.fn();
      const onView = vi.fn();
      const { baseElement } = render(
        <ToastProvider toastLabel="Notification" regionLabel="Notifications">
          <Toast
            open
            tone={tone}
            type="background"
            lead="Needs you"
            title="New notification"
            closeLabel="Dismiss"
            onOpenChange={onOpenChange}
            action={{ altText: 'Open the bell', children: <Button onClick={onView}>View</Button> }}
          />
        </ToastProvider>,
      );
      const toast = baseElement.querySelector('li') as HTMLElement;
      expect(toast.querySelector(tone === 'info' ? '.bg-brand-subtle' : `.bg-${tone}-bg`)).not.toBeNull();
      expect(toast.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
      expect(toast.textContent).toContain('Needs you');
      // News nobody asked for is announced politely.
      expect(baseElement.querySelector('[aria-live="polite"]')).not.toBeNull();
      expect(baseElement.querySelector('[aria-live="assertive"]')).toBeNull();
      expect((await axe.run(baseElement)).violations).toEqual([]);
      await userEvent.tab();
      await userEvent.tab();
      expect(document.activeElement?.textContent).toBe('View');
      await userEvent.keyboard('{Enter}');
      expect(onView).toHaveBeenCalled();
      expect(onOpenChange).toHaveBeenCalledWith(false);
    },
  );
});

describe('Tooltip', () => {
  it('repeats visible text on keyboard focus and hides on Escape', async () => {
    render(
      <Tooltip content="Copy link">
        <Button>Copy link</Button>
      </Tooltip>,
    );
    await userEvent.tab();
    expect((await screen.findByRole('tooltip')).textContent).toBe('Copy link');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  // SAFETY: mutation check: dropped the openOnTap click handler -> this test failed (no tooltip on tap)
  it('openOnTap: a tap on a chart value shows it, where touch has no hover or focus (AIV-P1-175)', async () => {
    render(
      <Tooltip openOnTap content="Proven 1 of 5">
        {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-tabindex -- a stand-in for NeedLevelBar: a chart value a keyboard reaches for its detail */}
        <span role="img" aria-label="Proven 1 of 5" tabIndex={0}>
          1 / 3
        </span>
      </Tooltip>,
    );
    await userEvent.pointer({ keys: '[TouchA]', target: screen.getByRole('img'), pointerName: 'touch' });
    expect((await screen.findByRole('tooltip')).textContent).toBe('Proven 1 of 5');
  });

  // SAFETY: mutation check: onOpenChange passed `next` straight to setOpen -> this test failed (closed on the scroll)
  it('openOnTap: stays open on focus while the page scrolls the value into view; Escape still closes it', async () => {
    render(
      <Tooltip openOnTap content="Proven 1 of 5">
        {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-tabindex -- a stand-in for NeedLevelBar: a chart value a keyboard reaches for its detail */}
        <span role="img" aria-label="Proven 1 of 5" tabIndex={0}>
          1 / 3
        </span>
      </Tooltip>,
    );
    await userEvent.tab();
    await screen.findByRole('tooltip');
    fireEvent.scroll(document);
    expect(screen.getByRole('tooltip')).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
    // Focus leaving closes it.
    await userEvent.tab({ shift: true });
    await userEvent.tab();
    await screen.findByRole('tooltip');
    screen.getByRole('img').blur();
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });
});

describe('Card', () => {
  // SAFETY: mutation check: tone ignored -> failed; legend rendered after the body -> failed
  it('draws each tone with its own padding, and a fieldset card keeps its legend first', () => {
    render(
      <>
        <Card tone="ink">ink</Card>
        <Card tone="inset">inset</Card>
        <Card as="fieldset" tone="inset" legend="Person 1">
          field
        </Card>
      </>,
    );
    expect(screen.getByText('ink').parentElement?.className).toContain('border-text');
    expect(screen.getByText('ink').parentElement?.className).toContain('max-sm:p-4');
    expect(screen.getByText('inset').parentElement?.className).toContain('p-3');
    const group = screen.getByRole('group', { name: 'Person 1' });
    expect(group.firstElementChild?.tagName).toBe('LEGEND');
  });

  // SAFETY: mutation check: Card ignored loading -> failed; moved aria-busy off the body region -> failed
  it('Scenario: Loading uses a skeleton, not a spinner over content', () => {
    render(
      <Card title="Evidence" loading loadingLabel="Loading evidence">
        <p>Commit range</p>
      </Card>,
    );
    expect(screen.queryByText('Commit range')).toBeNull();
    const body = document.querySelector('[aria-busy="true"]');
    const bars = body?.querySelectorAll('[aria-hidden="true"]') ?? [];
    expect(bars).toHaveLength(3);
    expect(bars[0]?.className).toContain('bg-score-track');
    expect(bars[0]?.className).not.toContain('animate-pulse');
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Loading evidence');
    expect(body?.contains(status)).toBe(false); // a label inside a busy region may never be read
    expect(screen.getByRole('heading', { level: 3, name: 'Evidence' })).toBeTruthy();
  });

  it.each([
    ['default', 'shadow-1', 'p-6'],
    ['raised', 'shadow-pop', 'p-6'],
    ['page', 'bg-bg', 'p-6'],
    ['menu', 'bg-surface-raised', 'p-1'],
  ] as const)('the %s tone draws its box and padding, and flush drops only the padding', (tone, box, pad) => {
    render(
      <>
        <Card tone={tone}>padded</Card>
        <Card tone={tone} flush>
          flush
        </Card>
      </>,
    );
    const padded = screen.getByText('padded').parentElement?.className ?? '';
    const flush = screen.getByText('flush').parentElement?.className ?? '';
    expect(padded).toContain(box);
    expect(padded).toContain(pad);
    expect(flush).toContain(box);
    expect(flush).not.toContain(pad);
  });

  it('shows its body when loaded and empties the status', () => {
    render(
      <Card title="Evidence" level={2} loadingLabel="Loading evidence">
        <p>Commit range</p>
      </Card>,
    );
    expect(screen.getByText('Commit range')).toBeTruthy();
    expect(document.querySelector('[aria-busy]')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.getByRole('heading', { level: 2, name: 'Evidence' })).toBeTruthy();
  });

  // SAFETY: mutation check: Card ignored `as` -> failed; kept p-6 under `flush` -> failed; dropped contentClassName -> failed
  it('renders as the element asked for, without padding when flush, with body layout', () => {
    render(
      <ul>
        <Card as="li" flush contentClassName="flex gap-2">
          <p>Row</p>
        </Card>
      </ul>,
    );
    const card = screen.getByRole('listitem');
    expect(card.className).toContain('rounded-card');
    expect(card.className).not.toContain('p-6');
    expect(screen.getByText('Row').parentElement?.className).toBe('flex gap-2');
  });
});

describe('IconButton', () => {
  it('names itself by its label and shows the label in a tooltip on keyboard focus', async () => {
    const onClick = vi.fn();
    render(
      <IconButton
        label="Add meeting link"
        aria-label="Add meeting link for Karim Nasser"
        icon={<svg aria-hidden="true" />}
        onClick={onClick}
      />,
    );
    await userEvent.tab();
    expect((await screen.findByRole('tooltip')).textContent).toBe('Add meeting link');
    await userEvent.click(screen.getByRole('button', { name: 'Add meeting link for Karim Nasser' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: a disabled IconButton rendered without the Tooltip -> this test failed (focus lost)
  it('keeps its button, and keyboard focus, while it turns disabled and back (a pending action)', async () => {
    const { rerender } = render(<IconButton label="Start interview" icon={<svg aria-hidden="true" />} />);
    await userEvent.tab();
    const button = screen.getByRole('button', { name: 'Start interview' });
    rerender(<IconButton label="Start interview" icon={<svg aria-hidden="true" />} disabled />);
    expect(screen.getByRole('button', { name: 'Start interview' })).toBe(button);
    rerender(<IconButton label="Start interview" icon={<svg aria-hidden="true" />} />);
    expect(document.activeElement).toBe(button);
  });

  it('a disabled one keeps its name and shows no tooltip on hover', async () => {
    render(<IconButton label="Start interview" icon={<svg aria-hidden="true" />} disabled />);
    const button = screen.getByRole('button', { name: 'Start interview' });
    expect(button.hasAttribute('disabled')).toBe(true);
    await userEvent.hover(button);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
