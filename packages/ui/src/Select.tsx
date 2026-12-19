'use client';

import * as SelectPrimitive from '@radix-ui/react-select';
import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type FocusEvent,
  type ReactNode,
} from 'react';
import { cx } from './cx.ts';
import { fieldClass } from './Field.tsx';

export type SelectOption = { value: string; label: string; disabled: boolean; group?: string | undefined };

type NodeProps = { value?: string | number; disabled?: boolean; label?: string; children?: ReactNode };

const textOf = (node: ReactNode): string =>
  Children.toArray(node)
    .map((child) =>
      typeof child === 'string' || typeof child === 'number'
        ? String(child)
        : isValidElement<NodeProps>(child)
          ? textOf(child.props.children)
          : '',
    )
    .join('');

/** Reads `<option>` and `<optgroup>` children (also inside fragments and arrays) into a flat list. */
export function readOptions(children: ReactNode, group?: string): SelectOption[] {
  return Children.toArray(children).flatMap((child): SelectOption[] => {
    if (!isValidElement<NodeProps>(child)) return [];
    const { props } = child;
    if (child.type === Fragment) return readOptions(props.children, group);
    if (child.type === 'optgroup') return readOptions(props.children, props.label);
    if (child.type !== 'option') return [];
    const label = textOf(props.children);
    return [
      {
        value: props.value === undefined ? label.trim() : String(props.value),
        label,
        disabled: !!props.disabled,
        group,
      },
    ];
  });
}

const check = (
  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75">
    <path d="m3.5 8.5 3 3 6-7" />
  </svg>
);

export const chevron = (
  <SelectPrimitive.Icon asChild>
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="pointer-events-none size-4 shrink-0 text-text-2"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="m4 6 4 4 4-4" />
    </svg>
  </SelectPrimitive.Icon>
);

const itemClass =
  'relative flex min-h-11 cursor-pointer select-none items-center rounded-control ps-8 pe-2.5 text-body text-text ' +
  'outline-none data-highlighted:bg-surface-subtle data-disabled:cursor-not-allowed data-disabled:opacity-50';

/**
 * The list of a select: opens below its trigger (never over it), as wide as the trigger at least, scrolls inside the
 * room the page has, and flips above only when there is none below. In a portal above a Dialog's overlay.
 */
export function SelectList({ options }: { options: readonly SelectOption[] }) {
  const groups = options.reduce<{ label: string | undefined; items: SelectOption[] }[]>((all, option) => {
    const last = all.at(-1);
    if (last && last.label === option.group) last.items.push(option);
    else all.push({ label: option.group, items: [option] });
    return all;
  }, []);
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        position="popper"
        side="bottom"
        align="start"
        sideOffset={4}
        collisionPadding={8}
        // Never taller or wider than the room Radix measures; as wide as the button at least.
        style={{
          minWidth: 'var(--radix-select-trigger-width)',
          maxWidth: 'min(32rem, var(--radix-select-content-available-width))',
          maxHeight: 'var(--radix-select-content-available-height)',
        }}
        className="z-60 overflow-hidden rounded-card border border-border bg-surface-raised text-body text-text shadow-pop"
      >
        <SelectPrimitive.Viewport className="p-1">
          {groups.map(({ label, items }) => {
            const rows = items.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                data-value={o.value}
                className={itemClass}
              >
                <SelectPrimitive.ItemIndicator className="absolute start-2 flex">{check}</SelectPrimitive.ItemIndicator>
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
              </SelectPrimitive.Item>
            ));
            return label === undefined ? (
              <Fragment key="">{rows}</Fragment>
            ) : (
              <SelectPrimitive.Group key={label}>
                <SelectPrimitive.Label className="px-2.5 py-1.5 text-meta font-bold text-text-2">
                  {label}
                </SelectPrimitive.Label>
                {rows}
              </SelectPrimitive.Group>
            );
          })}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

export type SelectProps = Omit<ComponentProps<'select'>, 'multiple' | 'size'> & { children: ReactNode };

/**
 * A select whose list opens below the field (Radix), not the platform's popup, which Chrome and Safari on macOS draw
 * over the field. The options are the `<option>` children, as for a native select. A real `<select>` stays beside the
 * button as the field's value (hidden, same name, `required`, ref, `defaultValue`, `onChange` events), so forms,
 * FormData, React Hook Form and `event.target.value` work unchanged; the button carries the id, the label and the aria-*.
 */
// shortcut: a value set on the ref from outside (form.reset(), RHF setValue) shows on the button at the next render, not at once; give it a store when a caller needs that
export function Select({
  children,
  className,
  value,
  defaultValue,
  name,
  required,
  disabled,
  form,
  autoComplete,
  onChange,
  onBlur,
  ref,
  ...rest
}: SelectProps) {
  const options = readOptions(children);
  const native = useRef<HTMLSelectElement | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState(String(value ?? defaultValue ?? options.find((o) => !o.disabled)?.value ?? ''));
  // The native select is the source of truth; mirror it when the parent's value or the option list changes.
  const optionKey = options.map((o) => o.value).join('\u0000');
  useLayoutEffect(() => {
    const current = native.current?.value;
    if (current !== undefined) setShown(current);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- these are the triggers; the value is read from the DOM
  }, [value, optionKey]);
  useLayoutEffect(() => {
    const reset = () => queueMicrotask(() => setShown(native.current?.value ?? ''));
    const owner = native.current?.form;
    owner?.addEventListener('reset', reset);
    return () => owner?.removeEventListener('reset', reset);
  }, []);
  const setNative = useCallback(
    (element: HTMLSelectElement | null) => {
      native.current = element;
      if (typeof ref === 'function') ref(element);
      else if (ref) ref.current = element;
    },
    [ref],
  );
  const choose = (next: string) => {
    const element = native.current;
    if (!element) return;
    element.value = next;
    element.dispatchEvent(new Event('change', { bubbles: true }));
    // A controlled parent that refused the change has put the old value back by now.
    queueMicrotask(() => setShown(element.value));
  };
  const label = options.find((o) => o.value === shown)?.label;
  return (
    <span className="relative block">
      <SelectPrimitive.Root value={shown} onValueChange={choose} disabled={disabled}>
        <SelectPrimitive.Trigger
          ref={trigger}
          {...(rest as ComponentProps<'button'>)}
          className={cx(
            fieldClass,
            'flex h-11 cursor-pointer items-center justify-between gap-2 pe-3 text-start',
            className,
          )}
          onBlur={(event) =>
            onBlur?.({
              ...event,
              target: native.current,
              currentTarget: native.current,
            } as unknown as FocusEvent<HTMLSelectElement>)
          }
        >
          <SelectPrimitive.Value className="min-w-0 truncate">{label ?? ''}</SelectPrimitive.Value>
          {chevron}
        </SelectPrimitive.Trigger>
        <SelectList options={options} />
      </SelectPrimitive.Root>
      <select
        ref={setNative}
        aria-hidden="true"
        tabIndex={-1}
        className="pointer-events-none absolute inset-0 size-full opacity-0"
        {...{ name, required, disabled, form, autoComplete, onChange }}
        {...(value === undefined ? { defaultValue } : { value })}
        // A browser's "choose an item" bubble or a script focus lands on the visible button.
        onFocus={() => trigger.current?.focus()}
      >
        {children}
      </select>
    </span>
  );
}
