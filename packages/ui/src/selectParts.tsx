import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { fieldClass } from './Field.tsx';

// What Select and LazySelect share, with no Radix in it: LazySelect must not pull the Select code in until it is used.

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

export const selectTriggerClass = `${fieldClass} flex h-11 cursor-pointer items-center justify-between gap-2 pe-3 text-start`;

export const chevronIcon = (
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
);
