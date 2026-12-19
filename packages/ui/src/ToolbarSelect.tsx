'use client';

import { useId } from 'react';
import { Label } from './Field.tsx';

export type ToolbarSelectProps = {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onValueChange: (value: string) => void;
};

/** A native select that carries its label inside: "Job: All jobs". */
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
      <select
        id={id}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        className="-my-px h-11 min-w-0 flex-1 cursor-pointer appearance-none truncate rounded-control bg-transparent pe-9 text-body font-bold text-text focus-visible:outline-none"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-text-2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d="m4 6 4 4 4-4" />
      </svg>
    </span>
  );
}
