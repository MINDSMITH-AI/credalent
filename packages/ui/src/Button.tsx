import type { ComponentProps } from 'react';
import { cx } from './cx.ts';

/** `destructive`: a secondary button in the error colour (Archive, Delete); never the one primary of a view. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'compact' | 'standard' | 'touch' | 'large' | 'iconOnly' | 'wrap';

// DESIGN.md (Credalent Blue): 44 everywhere, 52 large (website and sign-in pages). `compact` is 36 only inside a dense
// table (`data-dense`, the DataTable's) with a fine pointer, so it cannot shrink a button anywhere else. One primary per view.
const base =
  'inline-flex items-center justify-center gap-2 rounded-control border font-bold ' +
  'pointer-coarse:min-h-11 cursor-pointer transition-colors duration-motion ease-case motion-reduce:transition-none ' +
  'disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-subtle disabled:text-text-3 disabled:shadow-none';

const variants: Record<ButtonVariant, string> = {
  primary: 'border-action bg-action text-on-action shadow-action hover:border-action-hover hover:bg-action-hover',
  secondary: 'border-border-strong bg-surface text-text shadow-control hover:bg-surface-subtle',
  destructive: 'border-border-strong bg-surface text-err-text shadow-control hover:bg-surface-subtle',
  ghost: 'border-transparent bg-transparent text-text-2 hover:bg-surface-subtle hover:text-text',
};

const sizes: Record<ButtonSize, string> = {
  compact:
    'h-11 px-4 text-label whitespace-nowrap in-data-dense:pointer-fine:h-9 in-data-dense:px-3 in-data-dense:text-meta',
  standard: 'h-11 px-4 text-label whitespace-nowrap',
  touch: 'h-11 px-4 text-label whitespace-nowrap',
  large: 'h-13 px-5.5 text-card whitespace-nowrap',
  // Square, for an icon with an aria-label (close, more, a row's actions): 36 in a dense table, as `compact` is.
  iconOnly: 'size-11 whitespace-nowrap in-data-dense:pointer-fine:size-9',
  // Text that may run to two lines (the assistant's suggested questions, AIV-P2-029): at least 44 px, start-aligned.
  // No `whitespace-nowrap` here: two classes for one property are ordered by Tailwind, not by the class list, and
  // `whitespace-nowrap` sorts after `whitespace-normal`, so a nowrap in the base kept this on one line (AIV-P1-458).
  wrap: 'min-h-11 justify-start px-3.5 py-2.5 text-start text-body whitespace-normal',
};

/** The button's classes, for a link that must look like one (`<Link className={buttonClassName('secondary')}>`). */
export const buttonClassName = (variant: ButtonVariant = 'secondary', size: ButtonSize = 'standard') =>
  cx(base, variants[variant], sizes[size]);

export type ButtonProps = ComponentProps<'button'> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

const ariaDisabled =
  'aria-disabled:cursor-not-allowed aria-disabled:border-border aria-disabled:bg-surface-subtle aria-disabled:text-text-3 aria-disabled:shadow-none';

/**
 * A disabled button keeps a visible reason as its label, e.g. "Unavailable", never opacity alone.
 * `aria-disabled` follows `disabled`, or is passed for a button that stays focusable while it can do nothing. `className` is for layout (margin, width, grid placement), not for
 * overriding size, padding or colour: classes are joined, not merged, so use `size` and `variant` instead.
 */
export function Button({
  variant = 'secondary',
  size = 'standard',
  type = 'button',
  disabled,
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      // Here, not in `buttonClassName`: links and buttons that borrow its look keep it.
      className={cx(buttonClassName(variant, size), ariaDisabled, className)}
      {...props}
      aria-disabled={disabled || props['aria-disabled'] || undefined}
    />
  );
}
