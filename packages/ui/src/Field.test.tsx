import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { contrast, resolveColour, type Theme } from '../test/theme.ts';
import { Checkbox } from './Checkbox.tsx';
import { Field, Input, Label, Select, Textarea } from './Field.tsx';

function UpperCaseInput() {
  const [value, setValue] = useState('');
  return <Input aria-label="Search" value={value} onChange={(e) => setValue(e.target.value.toUpperCase())} />;
}

describe('Input and Label', () => {
  it('is a real input named by its label, 44px at every pointer', async () => {
    render(
      <>
        <Label htmlFor="title">Job title</Label>
        <Input id="title" />
      </>,
    );
    const input = screen.getByRole('textbox', { name: 'Job title' });
    expect(input.className.split(' ')).toEqual(expect.arrayContaining(['h-11']));
    await userEvent.type(input, 'Platform engineer');
    expect(input).toHaveProperty('value', 'Platform engineer');
  });

  it('is controlled when given a value', async () => {
    render(<UpperCaseInput />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Search' }), 'ab');
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveProperty('value', 'AB');
  });

  it('marks an invalid value for assistive technology and draws it in the error token', () => {
    render(<Input aria-label="Email" aria-invalid />);
    const input = screen.getByRole('textbox', { name: 'Email' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.className).toContain('aria-invalid:border-err-text');
    expect(input.className).toContain('aria-invalid:inset-ring-err-text');
  });

  it('a disabled input cannot be edited', async () => {
    render(<Input aria-label="Locked" disabled defaultValue="Fixed" />);
    await userEvent.type(screen.getByRole('textbox', { name: 'Locked' }), 'x');
    expect(screen.getByRole('textbox', { name: 'Locked' })).toHaveProperty('value', 'Fixed');
  });
});

// Owner decision, 18 Nov 2026: form fields use --field-border, at least 3:1 (WCAG 1.4.11) against their fill and
// every surface they sit on; other borders keep --border / --border-strong.
// SAFETY: mutation check: field-border set to the border-strong values (#CFC8C0 / #4A4355) -> both themes failed
describe('field border contrast', () => {
  it.each<Theme>(['light', 'dark'])('Input, Textarea and Select borders reach 3:1 on every surface in %s', (theme) => {
    render(
      <>
        <Input aria-label="Title" />
        <Textarea aria-label="Reason" />
        <Select aria-label="Stage">
          <option>Round 1</option>
        </Select>
      </>,
    );
    for (const el of [...screen.getAllByRole('textbox'), screen.getByRole('combobox')])
      expect(el.className.split(' ')).toContain('border-field-border');
    const border = resolveColour('border-field-border', theme) ?? '';
    for (const ground of ['bg-surface', 'bg-bg', 'bg-surface-subtle', 'bg-surface-raised']) {
      expect(contrast(border, resolveColour(ground, theme) ?? '')).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('Textarea', () => {
  it('is a real multi-line textbox', async () => {
    render(<Textarea aria-label="Reason" />);
    const textarea = screen.getByRole('textbox', { name: 'Reason' });
    expect(textarea.tagName).toBe('TEXTAREA');
    await userEvent.type(textarea, 'Line one{Enter}Line two');
    expect(textarea).toHaveProperty('value', 'Line one\nLine two');
  });
});

describe('Select', () => {
  it('is a native select chosen by keyboard', async () => {
    render(
      <Select aria-label="Stage" defaultValue="r1">
        <option value="r1">Round 1</option>
        <option value="r2">Round 2</option>
      </Select>,
    );
    const select = screen.getByRole('combobox', { name: 'Stage' });
    await userEvent.selectOptions(select, 'Round 2');
    expect(select).toHaveProperty('value', 'r2');
    expect(select.className.split(' ')).toContain('h-11');
  });
});

describe('Checkbox', () => {
  it('toggles from its label and from Space, controlled or not', async () => {
    render(<Checkbox label="Mandatory" />);
    const box = screen.getByRole('checkbox', { name: 'Mandatory' });
    await userEvent.click(screen.getByText('Mandatory'));
    expect(box).toHaveProperty('checked', true);
    box.focus();
    await userEvent.keyboard(' ');
    expect(box).toHaveProperty('checked', false);
  });

  it('stays as the parent sets it when controlled', async () => {
    render(<Checkbox label="Mandatory" checked={false} onChange={() => {}} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mandatory' }));
    expect(screen.getByRole('checkbox', { name: 'Mandatory' })).toHaveProperty('checked', false);
  });

  it('a disabled checkbox cannot be toggled', async () => {
    render(<Checkbox label="Mandatory" disabled />);
    await userEvent.click(screen.getByText('Mandatory'));
    expect(screen.getByRole('checkbox', { name: 'Mandatory' })).toHaveProperty('checked', false);
  });
});

describe('Field', () => {
  it('names the control by its visible label and wires help and error to it', () => {
    render(
      <Field label="Work email" help="Use name@company.com" error="Enter an address with an @">
        {(c) => <Input {...c} />}
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Work email' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const described = (input.getAttribute('aria-describedby') ?? '').split(' ');
    // The error replaces the help line: one description, with an icon.
    expect(described.map((id) => document.getElementById(id)?.textContent)).toEqual(['Enter an address with an @']);
    expect(document.getElementById(described[0] ?? '')?.querySelector('svg')).toBeTruthy();
    expect(screen.queryByText('Use name@company.com')).toBeNull();
  });

  it('shows the help line, in text-3, until there is an error', () => {
    render(
      <Field label="Work email" help="Use name@company.com">
        {(c) => <Input {...c} />}
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Work email' });
    const help = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(help?.textContent).toBe('Use name@company.com');
    expect(help?.className).toContain('text-text-3');
  });

  it('ends the label of an optional field with the word, in the same label', () => {
    render(
      <Field label="Evidence" optional="(optional)">
        {(c) => <Input {...c} />}
      </Field>,
    );
    expect(screen.getByRole('textbox', { name: 'Evidence (optional)' })).toBeTruthy();
  });

  // SAFETY: mutation check: set aria-invalid without an error -> this test failed
  it('without an error or help the control is neither invalid nor described', () => {
    render(<Field label="Notes">{(c) => <Textarea {...c} />}</Field>);
    const box = screen.getByRole('textbox', { name: 'Notes' });
    expect(box.hasAttribute('aria-invalid')).toBe(false);
    expect(box.hasAttribute('aria-describedby')).toBe(false);
  });
});
