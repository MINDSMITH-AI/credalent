'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import { useId } from 'react';
import { Label } from './Field.tsx';
import { chevron, SelectList } from './Select.tsx';

export type ToolbarSelectProps = {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onValueChange: (value: string) => void;
};

/** A select (opens below, as Select) that carries its label inside: "Job: All jobs". */
export function ToolbarSelect({ label, value, options, onValueChange }: ToolbarSelectProps) {
  const id = useId();
  return (
    <span className="relative inline-flex h-11 max-w-full items-center gap-1.5 rounded-control border border-field-border bg-surface ps-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus max-md:w-full">
      <span className="flex shrink-0 text-text-2">
        <Label htmlFor={id} className="font-normal text-text-2">
          {label}
        </Label>
        <span aria-hidden="true">{':'}</span>
      </span>
      <SelectPrimitive.Root value={value} onValueChange={onValueChange}>
        <SelectPrimitive.Trigger
          id={id}
          className="-my-px flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-control bg-transparent pe-3 text-start text-body font-bold text-text focus-visible:outline-none"
        >
          {/* Radix drops className on Value, so the one-line rule sits on a wrapper. */}
          <span className="min-w-0 truncate">
            <SelectPrimitive.Value placeholder={options.find((option) => option.value === value)?.label ?? ''}>
              {options.find((option) => option.value === value)?.label ?? ''}
            </SelectPrimitive.Value>
          </span>
          {chevron}
        </SelectPrimitive.Trigger>
        <SelectList options={options.map((option) => ({ ...option, disabled: false }))} />
      </SelectPrimitive.Root>
    </span>
  );
}
