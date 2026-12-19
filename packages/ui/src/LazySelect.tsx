'use client';

import { useState, type ComponentType } from 'react';
import { cx } from './cx.ts';
import { chevronIcon, readOptions, selectTriggerClass } from './selectParts.tsx';
import type { SelectProps } from './Select.tsx';

/**
 * A Select that looks the same but ships its list code (Radix Select, about 25 kB gzip) only when it is first used, for a
 * page on a script budget (the public footer's theme switch). Press it and the real Select loads and opens at once.
 * shortcut: no hidden `<select>` before it loads, so it is for a controlled select outside a form; add one when a form needs it.
 */
export function LazySelect(props: SelectProps) {
  const [Loaded, setLoaded] = useState<ComponentType<SelectProps> | null>(null);
  if (Loaded) return <Loaded {...props} defaultOpen />;
  const { children, className, value, defaultValue, disabled, ...rest } = props;
  const chosen = String(value ?? defaultValue ?? '');
  const options = readOptions(children);
  // The select that loads takes the rest (`ref`, `name`, `onChange`, ...); the button shows only what names and describes it.
  const buttonProps = Object.fromEntries(
    Object.entries(rest).filter(([key]) => key === 'id' || key === 'title' || /^(aria|data)-/.test(key)),
  );
  return (
    <span className="relative block">
      <button
        type="button"
        aria-expanded="false"
        aria-haspopup="listbox"
        {...buttonProps}
        disabled={disabled}
        className={cx(selectTriggerClass, className)}
        onClick={() => void import('./Select.tsx').then((module) => setLoaded(() => module.Select))}
      >
        <span className="min-w-0 truncate">{options.find((o) => o.value === chosen)?.label}</span>
        {chevronIcon}
      </button>
    </span>
  );
}
