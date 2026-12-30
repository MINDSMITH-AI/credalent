import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Accordion, AccordionGroup } from './Accordion.tsx';

describe('Accordion', () => {
  // SAFETY: mutation check: dropped aria-expanded and the hidden panel -> both assertions failed
  it('is closed with its panel hidden, and Enter and Space toggle it with aria-expanded', async () => {
    const onOpenChange = vi.fn();
    render(
      <Accordion title="Links and reminders" onOpenChange={onOpenChange}>
        <input aria-label="Days" />
      </Accordion>,
    );
    const button = screen.getByRole('button', { name: 'Links and reminders' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('textbox', { name: 'Days' })).toBeNull();
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('textbox', { name: 'Days' })).toBeTruthy();
    await userEvent.keyboard(' ');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it('follows `open` when the caller controls it', () => {
    render(
      <Accordion title="Timings" open>
        <p>Body</p>
      </Accordion>,
    );
    expect(screen.getByRole('button', { name: 'Timings' }).getAttribute('aria-expanded')).toBe('true');
  });
});

describe('AccordionGroup', () => {
  // SAFETY: mutation check: gave each row its own state inside the group -> this test failed
  it('keeps one row open at a time, and Enter and Space toggle a row', async () => {
    render(
      <AccordionGroup>
        <Accordion title="One">
          <p>Body one</p>
        </Accordion>
        <Accordion title="Two">
          <p>Body two</p>
        </Accordion>
      </AccordionGroup>,
    );
    const one = screen.getByRole('button', { name: 'One' });
    const two = screen.getByRole('button', { name: 'Two' });
    one.focus();
    await userEvent.keyboard('{Enter}');
    expect(one.getAttribute('aria-expanded')).toBe('true');
    two.focus();
    await userEvent.keyboard(' ');
    expect(two.getAttribute('aria-expanded')).toBe('true');
    expect(one.getAttribute('aria-expanded')).toBe('false');
    await userEvent.keyboard(' ');
    expect(two.getAttribute('aria-expanded')).toBe('false');
  });

  // AIV-P1-778 (F40).
  it('with `rowToggles`, opens from anywhere on the row, but not from its action', async () => {
    render(
      <Accordion
        title="Members"
        meta="4 people"
        toggleLabel="Show details, Members"
        rowToggles
        action={<a href="#invite">Invite</a>}
      >
        <p>Body</p>
      </Accordion>,
    );
    const toggle = screen.getByRole('button', { name: 'Show details, Members' });
    await userEvent.click(screen.getByRole('link', { name: 'Invite' }));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    // A click that ends a selection of the row's words leaves it as it is.
    window.getSelection()?.selectAllChildren(screen.getByText('4 people'));
    fireEvent.click(screen.getByText('4 people'));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    window.getSelection()?.removeAllRanges();
    await userEvent.click(screen.getByText('4 people'));
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    // The chevron itself toggles once, not twice through the row.
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});
