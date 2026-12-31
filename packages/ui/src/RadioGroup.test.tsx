import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { contrast, resolveColour, type Theme } from '../test/theme.ts';
import { CardRadioGroup, RadioGroup, SegmentedControl, TabRadioGroup, type ChoiceOption } from './RadioGroup.tsx';

const shown: ChoiceOption[] = [
  { value: 'not', label: 'Not shown' },
  { value: 'partly', label: 'Partly shown' },
  { value: 'clearly', label: 'Clearly shown' },
  { value: 'strongly', label: 'Strongly shown' },
];

function Controlled() {
  const [value, setValue] = useState('partly');
  return <SegmentedControl legend="Shown in evidence" options={shown} value={value} onValueChange={setValue} />;
}

describe('SegmentedControl', () => {
  // SAFETY: mutation check: type="radio" -> type="checkbox" -> failed (no radio role, no arrow-key walk)
  it('Scenario: The segmented control works by keyboard', async () => {
    const onValueChange = vi.fn();
    render(<SegmentedControl legend="Shown in evidence" options={shown} onValueChange={onValueChange} />);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowRight}{ArrowRight} ');
    const clearly = screen.getByRole('radio', { name: 'Clearly shown' });
    expect(clearly).toHaveProperty('checked', true);
    expect(document.activeElement).toBe(clearly);
    expect(screen.getByRole('radiogroup', { name: 'Shown in evidence' })).toBeTruthy();
    expect(onValueChange).toHaveBeenLastCalledWith('clearly');
  });

  it('is controlled when given a value', async () => {
    render(<Controlled />);
    expect(screen.getByRole('radio', { name: 'Partly shown' })).toHaveProperty('checked', true);
    await userEvent.click(screen.getByText('Strongly shown'));
    expect(screen.getByRole('radio', { name: 'Strongly shown' })).toHaveProperty('checked', true);
  });

  it('a controlled value the parent does not change stays put', async () => {
    render(<SegmentedControl legend="Shown in evidence" options={shown} value="not" />);
    await userEvent.click(screen.getByText('Clearly shown'));
    expect(screen.getByRole('radio', { name: 'Not shown' })).toHaveProperty('checked', true);
  });
});

const segmentClasses = (name: string) =>
  screen.getByRole('radio', { name }).closest('label')?.className.split(' ') ?? [];

describe('SegmentedControl size and disabled state', () => {
  // SAFETY: mutation check: min-h-9.5 -> h-8 -> failed
  // AIV-P1-530: a 38px segment in a 3px track is a 44px control; the ::before keeps the 44px hit area (AGENTS.md §4).
  it('the track is 44px: 38px segments, the text of a button, a 44px hit area', () => {
    render(<SegmentedControl legend="Shown in evidence" options={shown} />);
    expect(segmentClasses('Not shown')).toEqual(
      expect.arrayContaining(['min-h-9.5', 'before:-inset-y-0.75', 'text-label']),
    );
    expect(screen.getByRole('radio', { name: 'Not shown' }).closest('div')?.className).toContain('p-0.75');
    // Credalent Blue .cr-seg: the checked segment is a raised surface, not the action colour.
    expect(segmentClasses('Not shown')).toEqual(
      expect.arrayContaining(['has-checked:bg-surface', 'has-checked:shadow-control']),
    );
    expect(segmentClasses('Not shown').some((c) => /^h-\d/.test(c))).toBe(false);
  });

  // A submitted scorecard: the chosen answer stays readable when the group is disabled.
  // SAFETY: mutation check: removed the has-checked:has-disabled classes -> failed; their ground bg-surface -> bg-action -> failed
  it.each<Theme>(['light', 'dark'])('a checked segment of a disabled group keeps 4.5:1 in %s', (theme) => {
    render(<SegmentedControl legend="Shown in evidence" options={shown} value="clearly" disabled />);
    const classes = segmentClasses('Clearly shown');
    const pick = (prefix: string) =>
      classes.find((c) => c.startsWith(`has-checked:has-disabled:${prefix}`))?.replace('has-checked:has-disabled:', '');
    const text = pick('text-');
    const ground = pick('bg-');
    expect(text && ground).toBeTruthy();
    const ratio = contrast(resolveColour(text ?? '', theme) ?? '', resolveColour(ground ?? '', theme) ?? '');
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

describe('RadioGroup', () => {
  it('passes required, aria-invalid and aria-describedby through', () => {
    render(<RadioGroup legend="Weight" options={shown} required aria-invalid aria-describedby="weight-error" />);
    const group = screen.getByRole('radiogroup', { name: 'Weight' });
    expect(group.getAttribute('aria-invalid')).toBe('true');
    expect(group.getAttribute('aria-describedby')).toBe('weight-error');
    for (const radio of screen.getAllByRole('radio')) expect(radio).toHaveProperty('required', true);
  });

  it('is uncontrolled with a default value and names the group by its legend', async () => {
    render(<RadioGroup legend="Weight" options={shown} defaultValue="strongly" />);
    expect(screen.getByRole('radiogroup', { name: 'Weight' }).tagName).toBe('FIELDSET');
    expect(screen.getByRole('radio', { name: 'Strongly shown' })).toHaveProperty('checked', true);
    await userEvent.click(screen.getByRole('radio', { name: 'Not shown' }));
    expect(screen.getByRole('radio', { name: 'Not shown' })).toHaveProperty('checked', true);
  });

  it('disables every option when disabled', async () => {
    render(<RadioGroup legend="Weight" options={shown} disabled />);
    await userEvent.click(screen.getByText('Partly shown'));
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio.matches(':disabled')).toBe(true);
      expect(radio).toHaveProperty('checked', false);
    }
  });
});

// AIV-P1-787, F160: the dark theme's raised segment alone could not be told from its track.
describe('SegmentedControl selected state', () => {
  // SAFETY: mutation check: removed has-checked:border-text-2 -> failed
  it.each<Theme>(['light', 'dark'])('the checked segment is outlined at 3:1 or more in %s', (theme) => {
    render(<SegmentedControl legend="Shown in evidence" options={shown} value="clearly" />);
    const border = segmentClasses('Clearly shown')
      .find((c) => c.startsWith('has-checked:border-'))
      ?.replace('has-checked:', '');
    expect(border).toBeTruthy();
    const ratio = contrast(resolveColour(border ?? '', theme) ?? '', resolveColour('bg-surface-subtle', theme) ?? '');
    expect(ratio).toBeGreaterThanOrEqual(3);
  });
});

describe('RadioGroup size', () => {
  // SAFETY: mutation check: size-4.5 -> size-4 -> failed
  it('the radio input is 18 px', () => {
    render(<RadioGroup legend="Shown in evidence" options={shown} />);
    expect(screen.getByRole('radio', { name: 'Not shown' }).className.split(' ')).toContain('size-4.5');
  });
});

describe.each([
  ['CardRadioGroup', CardRadioGroup],
  ['TabRadioGroup', TabRadioGroup],
])('%s', (_name, Group) => {
  it('is a named radio group, chosen by arrow keys or a click, with a ring on the focused option', async () => {
    const onValueChange = vi.fn();
    render(<Group legend="Source" options={shown} onValueChange={onValueChange} />);
    expect(screen.getByRole('radiogroup', { name: 'Source' })).toBeTruthy();
    for (const radio of screen.getAllByRole('radio')) expect(radio).toHaveProperty('checked', false);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowRight}');
    expect(onValueChange).toHaveBeenLastCalledWith('partly');
    await userEvent.click(screen.getByRole('radio', { name: 'Strongly shown' }));
    expect(screen.getByRole('radio', { name: 'Strongly shown' })).toHaveProperty('checked', true);
    expect(segmentClasses('Strongly shown')).toContain('has-focus-visible:outline-3');
  });

  it('chooses nothing while disabled', async () => {
    render(<Group legend="Source" options={shown} disabled />);
    await userEvent.click(screen.getByText('Partly shown'));
    expect(screen.getByRole('radio', { name: 'Partly shown' })).toHaveProperty('checked', false);
  });
});
