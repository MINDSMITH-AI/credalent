'use client';

import { cloneElement, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { buttonClassName } from './Button.tsx';
import { IconButton } from './IconButton.tsx';
import { Tooltip } from './Tooltip.tsx';

export type RowAction = {
  id: string;
  /** The action in a few words: the tooltip. */
  label: string;
  /** The accessible name when the row must be named too: "Open Sara Al Qahtani" (it starts with `label`). */
  name?: string;
  /** One decorative icon, `aria-hidden` (a lucide icon at `size-4`). */
  icon: ReactNode;
} & (
  | {
      /** A link: pass the app's own link element, e.g. `<Link href={…} />`; it gets the class, name and icon. */
      link: ReactElement<{ className?: string; 'aria-label'?: string; children?: ReactNode }>;
      /** A link cannot be disabled: leave the action out instead. */
      disabled?: never;
      onClick?: never;
    }
  | {
      link?: never;
      /** The event's target is the button pressed, for a dialog that returns focus to it. */
      onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
      disabled?: boolean;
    }
);

/**
 * A table row's actions, in every table: icon-only, each named and with a tooltip, at the row's end. Put it in a
 * `DataTable` column marked `actions`, so the column is the same everywhere (AIV-P1-530).
 */
export function RowActions({ actions }: { actions: readonly RowAction[] }) {
  return (
    <div className="flex items-center justify-end gap-1">
      {actions.map(({ id, label, name, icon, link, onClick, disabled }) =>
        link ? (
          <Tooltip key={id} content={label}>
            {cloneElement(
              link,
              { className: buttonClassName('secondary', 'iconOnly'), 'aria-label': name ?? label },
              icon,
            )}
          </Tooltip>
        ) : (
          <IconButton key={id} label={label} aria-label={name} icon={icon} onClick={onClick} disabled={disabled} />
        ),
      )}
    </div>
  );
}
