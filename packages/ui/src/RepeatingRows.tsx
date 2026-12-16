'use client';

import { useId, useRef } from 'react';
import { Button } from './Button.tsx';
import { FieldError, Input } from './Field.tsx';
import { IconButton } from './IconButton.tsx';

function TrashIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
    </svg>
  );
}

/**
 * A list of one-field rows (DESIGN.md Forms, repeating rows): each row has Remove as a 44 px icon button whose name
 * includes the row's value, "Add a …" is a secondary button under the list that focuses the new row, Remove focuses the
 * next row, else the previous one, else "Add a …", and an error sits under its row. The rows are unordered, so there
 * is no reorder control. Removing changes the form only; Cancel undoes it.
 */
export function RepeatingRows({
  legend,
  hint,
  values,
  rowLabel,
  removeLabel,
  addLabel,
  error,
  onChange,
  onBlur,
}: {
  legend: string;
  hint: string;
  values: readonly string[];
  /** The accessible name of the row's field: "Indicator 2". */
  rowLabel: (n: number) => string;
  /** The accessible name of a row's Remove button, which includes the row's value: "Remove Prompt design". */
  removeLabel: (value: string) => string;
  addLabel: string;
  /** The message under row `i`, if any. */
  error: (i: number) => string | undefined;
  onChange: (next: string[]) => void;
  onBlur: (i: number) => void;
}) {
  const id = useId();
  // The row to focus once it is on the page: set when "Add" is pressed, taken by the new row's ref.
  const focusAt = useRef<number | null>(null);
  const name = (value: string, n: number) => value.trim() || rowLabel(n);
  const addButton = useRef<HTMLButtonElement>(null);
  const remove = (i: number) => {
    const left = values.length - 1;
    if (left === 0) addButton.current?.focus();
    else focusAt.current = i < left ? i : i - 1;
    onChange(values.filter((_, j) => j !== i));
  };
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-label text-text">{legend}</legend>
      <p className="text-meta text-text-3">{hint}</p>
      {values.length > 0 && (
        <ul className="flex flex-col gap-3">
          {values.map((value, i) => {
            const message = error(i);
            const label = name(value, i + 1);
            return (
              // The position is the row's identity: rows have no id, and a remove shifts the values up under it.
              <li key={i} className="flex flex-col gap-1.5">
                <div className="flex items-start gap-2">
                  <Input
                    ref={(el) => {
                      if (el && focusAt.current === i) {
                        focusAt.current = null;
                        el.focus();
                      }
                    }}
                    aria-label={rowLabel(i + 1)}
                    aria-invalid={message ? true : undefined}
                    aria-describedby={message ? `${id}-${i}-error` : undefined}
                    maxLength={200}
                    value={value}
                    onChange={(event) => onChange(values.map((v, j) => (j === i ? event.target.value : v)))}
                    onBlur={() => onBlur(i)}
                  />
                  <IconButton label={removeLabel(label)} icon={<TrashIcon />} onClick={() => remove(i)} />
                </div>
                {message && <FieldError id={`${id}-${i}-error`}>{message}</FieldError>}
              </li>
            );
          })}
        </ul>
      )}
      <div>
        <Button
          ref={addButton}
          type="button"
          variant="secondary"
          onClick={() => {
            focusAt.current = values.length;
            onChange([...values, '']);
          }}
        >
          {addLabel}
        </Button>
      </div>
    </fieldset>
  );
}
