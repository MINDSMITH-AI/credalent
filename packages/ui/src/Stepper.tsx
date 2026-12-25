'use client';

import { useState } from 'react';
import { Button } from './Button.tsx';

export type StepperProps = {
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (value: number) => void;
  /** Names the group, from i18n, e.g. "Weight of Ledger correctness". */
  label: string;
  /** The minus and plus buttons' names, e.g. "Lower weight of Ledger correctness". */
  decreaseLabel: string;
  increaseLabel: string;
  /** How the value reads, e.g. "30%". */
  valueText: string;
};

const sign = (plus: boolean) => (
  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
    <path d={plus ? 'M3 8h10M8 3v10' : 'M3 8h10'} />
  </svg>
);

/**
 * A minus and plus pair around a number (AIV-P1-698). A button at its bound stays focusable (`disabled` would drop the
 * keyboard focus): it is `aria-disabled` and does nothing. 36 px inside a `data-dense` region with a fine pointer, else 44 px.
 */
export function Stepper({ value, min, max, step, onValueChange, ...names }: StepperProps) {
  // Announced only while the recruiter is on it: a rebalance changes every row's number at once.
  const [focused, setFocused] = useState(false);
  const focus = { onFocus: () => setFocused(true), onBlur: () => setFocused(false) };
  // At or past a bound (a typed value can be), the button does nothing, so plus never lowers and minus never raises.
  const atMin = value <= min;
  const atMax = value >= max;
  return (
    <fieldset aria-label={names.label} className="flex items-center gap-1">
      <Button
        size="iconOnly"
        {...focus}
        aria-label={names.decreaseLabel}
        aria-disabled={atMin || undefined}
        onClick={() => !atMin && onValueChange(Math.min(max, Math.max(min, value - step)))}
      >
        {sign(false)}
      </Button>
      <output aria-live={focused ? 'polite' : 'off'} className="min-w-11 text-center text-label font-bold tabular-nums">
        {names.valueText}
      </output>
      <Button
        size="iconOnly"
        {...focus}
        aria-label={names.increaseLabel}
        aria-disabled={atMax || undefined}
        onClick={() => !atMax && onValueChange(Math.min(max, value + step))}
      >
        {sign(true)}
      </Button>
    </fieldset>
  );
}
