'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from './Button.tsx';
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
 * A list of rows with more than one field (DESIGN.md Forms, repeating rows), the sibling of `RepeatingRows`: each row has
 * Remove as a 44 px icon button, "Add …" is a secondary button under the list that focuses the new row's first field,
 * and Remove focuses the next row, else the previous one, else "Add …". The rows are unordered, so there is no reorder
 * control. Removing changes the form only; Cancel undoes it. Focus follows RepeatingRows' rules.
 */
export function RepeatingGroup({
  legend,
  hint,
  count,
  addLabel,
  removeLabel,
  onAdd,
  onRemove,
  error,
  errorId,
  columns,
  children,
}: {
  legend: string;
  hint: string;
  count: number;
  addLabel: string;
  /** The accessible name of row `i`'s Remove button. */
  removeLabel: (i: number) => string;
  onAdd: () => void;
  onRemove: (i: number) => void;
  /** A message about the group as a whole (a refusal that names the list), under the rows. */
  error?: ReactNode;
  errorId?: string;
  /** The row's grid columns from `sm` up, as a Tailwind class: the caller knows its fields. */
  columns: string;
  /** Row `i`'s fields. */
  children: (i: number) => ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const focusAt = useRef<number | null>(null);
  // Once the new or neighbouring row is on the page (after any render that follows Add or Remove): its first field takes focus.
  useEffect(() => {
    if (focusAt.current === null) return;
    list.current?.children[focusAt.current]?.querySelector<HTMLElement>('input, select, textarea')?.focus();
    focusAt.current = null;
  });
  return (
    <fieldset className="flex flex-col gap-3" aria-describedby={error ? errorId : undefined}>
      <legend className="text-label text-text">{legend}</legend>
      <p className="text-meta text-text-3">{hint}</p>
      {count > 0 && (
        <ul ref={list} className="flex flex-col gap-4">
          {Array.from({ length: count }, (_, i) => (
            // The position is the row's identity: rows have no id, and a remove shifts the rest up under it.
            <li key={i} className="flex items-start gap-2">
              <div className={`grid min-w-0 flex-1 gap-3 ${columns}`}>{children(i)}</div>
              <IconButton
                label={removeLabel(i)}
                icon={<TrashIcon />}
                onClick={() => {
                  if (count === 1) addButton.current?.focus();
                  else focusAt.current = i < count - 1 ? i : i - 1;
                  onRemove(i);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {error}
      <div>
        <Button
          ref={addButton}
          type="button"
          variant="secondary"
          onClick={() => {
            focusAt.current = count;
            onAdd();
          }}
        >
          {addLabel}
        </Button>
      </div>
    </fieldset>
  );
}
