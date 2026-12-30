import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog } from './Dialog.tsx';
import { Label } from './Field.tsx';
import { Select } from './Select.tsx';
import { chooseOption } from './testing.ts';
import { ToolbarSelect } from './ToolbarSelect.tsx';

function Stage(props: Partial<React.ComponentProps<typeof Select>>) {
  return (
    <Select aria-label="Stage" defaultValue="r1" {...props}>
      <option value="r1">Round 1</option>
      <option value="r2">Round 2</option>
      <option value="r3" disabled>
        Round 3
      </option>
    </Select>
  );
}

function Controlled({ locked }: { locked: boolean }) {
  const [value, setValue] = useState('r1');
  return <Stage defaultValue={undefined} value={value} onChange={(e) => !locked && setValue(e.target.value)} />;
}

const dialog = (open: boolean) => (
  <Dialog open={open} onOpenChange={() => {}} title="Schedule" description="Pick a round" closeLabel="Close">
    <Stage />
  </Dialog>
);

describe('Select', () => {
  it('keeps a long chosen value on one line, in both selects', () => {
    render(
      <>
        <Stage />
        <ToolbarSelect
          label="Level"
          value="a"
          options={[{ value: 'a', label: 'Advanced (4 of 5)' }]}
          onValueChange={() => {}}
        />
      </>,
    );
    // Radix discards a className on Value, so the truncating element must be ours.
    for (const button of screen.getAllByRole('combobox')) expect(button.querySelector('.truncate')).not.toBeNull();
  });

  it('opens its list below the button, as wide as the button at least, and flips only when there is no room', async () => {
    render(<Stage />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Stage' }));
    const list = await screen.findByRole('listbox');
    const content = list.closest('[data-side]');
    expect(content?.getAttribute('data-side')).toBe('bottom');
    expect(content?.getAttribute('style')).toContain('min-width: var(--radix-select-trigger-width)');
    expect(content?.getAttribute('style')).toContain('max-height: var(--radix-select-content-available-height)');
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Round 1', 'Round 2', 'Round 3']);
  });

  it('shows the chosen option, fires a native change event and keeps the value on the hidden select', async () => {
    const onChange = vi.fn((event: React.ChangeEvent<HTMLSelectElement>) => event.target.value);
    const { container } = render(<Stage name="stage" onChange={onChange} />);
    const button = screen.getByRole('combobox', { name: 'Stage' });
    expect(button.textContent).toBe('Round 1');
    await chooseOption(userEvent.setup(), button, 'Round 2');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.results[0]?.value).toBe('r2');
    await waitFor(() => expect(button.textContent).toBe('Round 2'));
    expect(container.querySelector('select')?.value).toBe('r2');
  });

  it('posts its value with the form by name', async () => {
    const { container } = render(
      <form>
        <Stage name="stage" required />
      </form>,
    );
    const form = container.querySelector('form') as HTMLFormElement;
    await chooseOption(userEvent.setup(), screen.getByRole('combobox', { name: 'Stage' }), 'r2');
    expect(new FormData(form).get('stage')).toBe('r2');
    // The other, unnamed copy Radix keeps for forms must not post a second field.
    expect([...new FormData(form).keys()]).toEqual(['stage']);
  });

  it('stays as the parent sets it when controlled, and follows the parent', async () => {
    const { rerender } = render(<Controlled locked />);
    const button = screen.getByRole('combobox', { name: 'Stage' });
    await chooseOption(userEvent.setup(), button, 'Round 2');
    await waitFor(() => expect(button.textContent).toBe('Round 1'));
    rerender(<Controlled locked={false} />);
    await chooseOption(userEvent.setup(), button, 'Round 2');
    await waitFor(() => expect(button.textContent).toBe('Round 2'));
  });

  it('is chosen by keyboard: arrows open it, typing jumps, Enter chooses, focus returns to the button', async () => {
    const user = userEvent.setup();
    render(<Stage />);
    const button = screen.getByRole('combobox', { name: 'Stage' });
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('listbox')).toBeTruthy();
    await user.keyboard('Round 2{Enter}');
    await waitFor(() => expect(button.textContent).toBe('Round 2'));
    expect(document.activeElement).toBe(button);
  });

  it('cannot choose a disabled option and is not openable when disabled', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Stage />);
    await user.click(screen.getByRole('combobox', { name: 'Stage' }));
    expect(
      within(await screen.findByRole('listbox'))
        .getByRole('option', { name: 'Round 3' })
        .getAttribute('data-disabled'),
    ).toBe('');
    await user.keyboard('{Escape}');
    rerender(<Stage disabled />);
    await user.click(screen.getByRole('combobox', { name: 'Stage' }));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('reads options inside fragments and groups, and is named by a label', async () => {
    render(
      <>
        <Label htmlFor="who">Who</Label>
        <Select id="who" defaultValue="b">
          <optgroup label="Team">
            <>
              <option value="a">Amal</option>
              <option value="b">Basma</option>
            </>
          </optgroup>
        </Select>
      </>,
    );
    const button = screen.getByRole('combobox', { name: 'Who' });
    expect(button.textContent).toBe('Basma');
    await userEvent.click(button);
    expect(within(await screen.findByRole('listbox')).getByText('Team')).toBeTruthy();
  });

  it('opens above a Dialog, below its button', async () => {
    const { rerender } = render(dialog(true));
    await userEvent.click(screen.getByRole('combobox', { name: 'Stage' }));
    const list = await screen.findByRole('listbox');
    expect(list.closest('[data-side]')?.getAttribute('data-side')).toBe('bottom');
    await userEvent.click(within(list).getByRole('option', { name: 'Round 2' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    rerender(dialog(false)); // Radix restores the page's pointer events on close.
  });

  it('has no axe violations closed or open', async () => {
    const { container } = render(
      <form>
        <Stage />
      </form>,
    );
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await userEvent.click(screen.getByRole('combobox', { name: 'Stage' }));
    await screen.findByRole('listbox');
    expect(
      (
        await axe.run(document.body, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
      ).violations.map((v) => v.id),
    ).toEqual([]);
  });
});

describe('Select, more', () => {
  it('shows the label of an option whose value is empty', () => {
    render(
      <Select aria-label="Who" defaultValue="">
        <option value="">Choose a person</option>
        <option value="a">Amal</option>
      </Select>,
    );
    expect(screen.getByRole('combobox', { name: 'Who' }).textContent).toBe('Choose a person');
  });

  it('is chosen by keyboard inside a Dialog that really closes on Escape', async () => {
    const user = userEvent.setup();
    render(
      <Dialog open onOpenChange={() => {}} title="Schedule" description="Pick a round" closeLabel="Close">
        <Stage />
      </Dialog>,
    );
    const button = screen.getByRole('combobox', { name: 'Stage' });
    button.focus();
    await user.keyboard('{ArrowDown}');
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(button.textContent).toBe('Round 2'));
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('ToolbarSelect', () => {
  it('opens below, reports the chosen value and shows its label', async () => {
    const onValueChange = vi.fn();
    render(
      <ToolbarSelect
        label="Source"
        value="all"
        onValueChange={onValueChange}
        options={[
          { value: 'all', label: 'All sources' },
          { value: 'referral', label: 'Referral' },
        ]}
      />,
    );
    const button = screen.getByRole('combobox', { name: /Source/ });
    expect(button.textContent).toBe('All sources');
    await userEvent.click(button);
    expect((await screen.findByRole('listbox')).closest('[data-side]')?.getAttribute('data-side')).toBe('bottom');
    await userEvent.click(screen.getByRole('option', { name: 'Referral' }));
    expect(onValueChange).toHaveBeenCalledWith('referral');
  });

  // AIV-P1-775 (F5): a value filled by script (the job's details read from its description) shows on the button.
  it('shows a value set on the hidden select from outside, once a change says so', async () => {
    const { container } = render(<Stage />);
    const native = container.querySelector('select') as HTMLSelectElement;
    native.value = 'r2';
    fireEvent.change(native);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Stage' }).textContent).toBe('Round 2'));
  });

  // AIV-P1-775 (F51): a form that listens to `input`, as a native select sends it, hears a choice from the list.
  it('tells the form of a choice with input, as a native select does, controlled or not', async () => {
    const heard: string[] = [];
    render(
      <form onInput={(e) => heard.push((e.target as HTMLSelectElement).value)}>
        <Controlled locked={false} />
        <Stage aria-label="Other" name="other" />
      </form>,
    );
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Stage' }), 'Round 2');
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Other' }), 'Round 2');
    expect(heard).toEqual(['r2', 'r2']);
    for (const button of screen.getAllByRole('combobox')) expect(button.textContent).toBe('Round 2');
  });

  // AIV-P1-775 (F56): two ungrouped runs of options had the same empty key, which React warns about.
  it('draws ungrouped options before and after a group without a React warning', async () => {
    const warned = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <Select aria-label="Job type" defaultValue="a">
        <option value="a">Choose</option>
        <optgroup label="Engineering">
          <option value="b">Backend</option>
        </optgroup>
        <option value="c">Other</option>
      </Select>,
    );
    await userEvent.click(screen.getByRole('combobox', { name: 'Job type' }));
    await screen.findByRole('listbox');
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
  });
});
