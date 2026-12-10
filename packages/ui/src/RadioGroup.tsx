'use client';

import { Fragment, useId, type ReactNode } from 'react';
import { cx } from './cx.ts';
import { Tooltip } from './Tooltip.tsx';

export type ChoiceOption = {
  value: string;
  label: ReactNode;
  disabled?: boolean;
  /** An icon-only option (`IconRadioGroup`): its word, as the accessible name and in a Tooltip on hover and focus. */
  word?: string;
};

export type RadioGroupProps = {
  legend: ReactNode;
  options: ChoiceOption[];
  name?: string;
  /** Controlled value; leave undefined and use defaultValue for an uncontrolled group. */
  value?: string;
  defaultValue?: string;
  /** Fires on every arrow press as well as clicks, so do not save on each change; save on submit. */
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  'aria-invalid'?: boolean;
  /** Id of a hint or error message for the group. */
  'aria-describedby'?: string;
  /** For layout (margin, width, grid placement), not for size, padding or colour. */
  className?: string;
  /** On each option's input, for a caller that must tell an arrow key from a click or Space (a save on every arrow press). */
  onOptionKeyDown?: (key: string) => void;
  /** An option lost focus; `toOption` is whether focus went to another option of this group (an arrow press). */
  onOptionBlur?: (toOption: boolean) => void;
};

export type Look = { legend: string; list: string; option: string; input: string };

const iconOnly = 'grid size-10 place-items-center pointer-coarse:size-11';

const visibleLegend = 'mb-2 text-meta font-semibold text-text';

const radio: Look = {
  legend: visibleLegend,
  list: 'flex flex-col',
  option:
    'inline-flex min-h-10 cursor-pointer items-center gap-2 text-body text-text pointer-coarse:min-h-11 ' +
    'has-disabled:cursor-not-allowed has-disabled:text-text-3',
  input: 'size-4 shrink-0 cursor-pointer accent-action disabled:cursor-not-allowed',
};

// The radio input is visually hidden, so its option draws the focus ring (DESIGN.md: 2 px --focus, offset 2 px).
// A checked option of a disabled group (a submitted scorecard) keeps readable text: ink on surface with a strong
// border, since text-3 on the action ground is under 4.5:1. The stacked variant wins over has-disabled alone.
const segmented: Look = {
  legend: visibleLegend,
  list: 'inline-flex flex-wrap gap-1 rounded-control bg-surface-subtle',
  option:
    'inline-flex min-h-10 cursor-pointer items-center rounded-control border border-transparent px-3 text-meta ' +
    'font-semibold text-text-2 transition-colors duration-120 ease-case motion-reduce:transition-none ' +
    'pointer-coarse:min-h-11 hover:text-text has-checked:bg-action has-checked:text-on-action ' +
    'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus ' +
    'has-disabled:cursor-not-allowed has-disabled:text-text-3 ' +
    'has-checked:has-disabled:border-border-strong has-checked:has-disabled:bg-surface has-checked:has-disabled:text-text',
  input: 'sr-only',
};

// Icon-only options (AIV-P2-071): a 40 px square (44 on touch) with the segmented look's ink when checked and its ring.
const icons: Look = {
  legend: 'sr-only',
  list: 'flex gap-1.5',
  option:
    `${iconOnly} cursor-pointer rounded-control border border-border-strong bg-surface text-text transition-colors ` +
    'duration-120 ease-case motion-reduce:transition-none hover:bg-surface-subtle has-checked:border-action ' +
    'has-checked:bg-action has-checked:text-on-action has-focus-visible:outline-2 has-focus-visible:outline-offset-2 ' +
    'has-focus-visible:outline-focus has-disabled:cursor-not-allowed has-disabled:text-text-3',
  input: 'sr-only',
};

export function Choices({
  legend,
  options,
  name,
  value,
  defaultValue,
  onValueChange,
  disabled,
  required,
  className,
  look,
  onOptionKeyDown,
  onOptionBlur,
  ...aria
}: RadioGroupProps & { look: Look }) {
  const groupName = useId();
  return (
    <fieldset role="radiogroup" disabled={disabled} className={cx('min-w-0', className)} {...aria}>
      <legend className={look.legend}>{legend}</legend>
      <div className={look.list}>
        {options.map((option) => {
          const choice = (
            <label className={look.option}>
              <input
                type="radio"
                name={name ?? groupName}
                value={option.value}
                disabled={option.disabled}
                required={required}
                aria-label={option.word}
                className={look.input}
                {...(value === undefined
                  ? { defaultChecked: option.value === defaultValue }
                  : { checked: option.value === value })}
                onKeyDown={onOptionKeyDown && ((event) => onOptionKeyDown(event.key))}
                onBlur={
                  onOptionBlur &&
                  ((event) =>
                    onOptionBlur(
                      event.relatedTarget instanceof HTMLInputElement &&
                        event.relatedTarget.name === event.currentTarget.name,
                    ))
                }
                onChange={() => onValueChange?.(option.value)}
              />
              {option.label}
            </label>
          );
          return option.word ? (
            <Tooltip key={option.value} content={option.word}>
              {choice}
            </Tooltip>
          ) : (
            <Fragment key={option.value}>{choice}</Fragment>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Native radios in a fieldset: arrow keys move and select, Space selects, the legend names the group. */
export function RadioGroup(props: RadioGroupProps) {
  return <Choices {...props} look={radio} />;
}

/** The same radio group drawn as segments, e.g. "Not shown / Partly shown / Clearly shown / Strongly shown". */
export function SegmentedControl(props: RadioGroupProps) {
  return <Choices {...props} look={segmented} />;
}

/** The same radio group with icon-only options, each with its `word` in a tooltip: pair it with a visible word elsewhere (touch has no hover). */
export function IconRadioGroup(props: RadioGroupProps) {
  return <Choices {...props} look={icons} />;
}
