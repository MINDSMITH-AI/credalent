'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, FieldError, IconButton, Input } from '@credalent/ui';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { useId, useRef } from 'react';

/**
 * A list of one-field rows (DESIGN.md Forms, repeating rows): each row has Move up, Move down and Remove as 44 px icon
 * buttons whose names include the row's value, "Add a …" is a secondary button under the list that focuses the new row,
 * and an error sits under its row. Removing changes the form only; Cancel undoes it.
 */
export function RepeatingRows({
  legend,
  hint,
  values,
  rowLabel,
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
  addLabel: string;
  /** The message under row `i`, if any. */
  error: (i: number) => string | undefined;
  onChange: (next: string[]) => void;
  onBlur: (i: number) => void;
}) {
  const t = useTranslations('ops.catalogue.editor.fields');
  const id = useId();
  // The row to focus once it is on the page: set when "Add" is pressed, taken by the new row's ref.
  const focusAt = useRef<number | null>(null);
  const name = (value: string, n: number) => value.trim() || rowLabel(n);
  const move = (from: number, to: number) => {
    const next = [...values];
    const [value] = next.splice(from, 1);
    next.splice(to, 0, value ?? '');
    onChange(next);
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
              // The position is the row's identity: rows have no id and a reorder rewrites the values.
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
                  <IconButton
                    label={t('moveUp', { value: label })}
                    icon={<ArrowUp aria-hidden="true" className="size-4" />}
                    disabled={i === 0}
                    onClick={() => move(i, i - 1)}
                  />
                  <IconButton
                    label={t('moveDown', { value: label })}
                    icon={<ArrowDown aria-hidden="true" className="size-4" />}
                    disabled={i === values.length - 1}
                    onClick={() => move(i, i + 1)}
                  />
                  <IconButton
                    label={t('remove', { value: label })}
                    icon={<Trash2 aria-hidden="true" className="size-4" />}
                    onClick={() => onChange(values.filter((_, j) => j !== i))}
                  />
                </div>
                {message && <FieldError id={`${id}-${i}-error`}>{message}</FieldError>}
              </li>
            );
          })}
        </ul>
      )}
      <div>
        <Button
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
