import { useId, type ComponentProps, type ReactNode } from 'react';
import { cx } from './cx.ts';

// Native elements keep the platform's keyboard, autofill and mobile pickers; tokens do the styling.
// `className` on these controls is for layout (margin, width, grid placement), not for size, padding or colour.
// Fields use --field-border (>= 3:1, WCAG 1.4.11); other borders keep --border / --border-strong.
const field =
  'w-full rounded-control border border-field-border bg-surface px-3 text-body text-text placeholder:text-text-3 ' +
  'transition-colors duration-motion ease-case motion-reduce:transition-none hover:border-text-3 ' +
  'disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-subtle disabled:text-text-3 ' +
  'aria-invalid:border-err-text aria-invalid:inset-ring-1 aria-invalid:inset-ring-err-text';

export type LabelProps = ComponentProps<'label'>;

export function Label({ className, ...props }: LabelProps) {
  // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- the caller passes htmlFor; this is the shared wrapper
  return <label className={cx('text-label text-text', className)} {...props} />;
}

export type InputProps = ComponentProps<'input'>;

export function Input({ className, type = 'text', ...props }: InputProps) {
  return <input type={type} className={cx(field, 'h-11', className)} {...props} />;
}

export type TextareaProps = ComponentProps<'textarea'>;

export function Textarea({ className, rows = 4, ...props }: TextareaProps) {
  return <textarea rows={rows} className={cx(field, 'py-2', className)} {...props} />;
}

export type SelectProps = ComponentProps<'select'> & { children: ReactNode };

/** A native select: options are `<option>` children with their text from props or i18n. */
export function Select({ className, ...props }: SelectProps) {
  return (
    <span className="relative block">
      <select className={cx(field, 'h-11 cursor-pointer appearance-none pe-9', className)} {...props} />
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

export type FieldControlProps = { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true };

export type FieldProps = {
  /** Always visible, above the control; a placeholder is only an example. */
  label: ReactNode;
  /** Set on an optional field: the label ends with it ("(optional)") in regular weight; required is the default. */
  optional?: ReactNode;
  /** The format, when it is not obvious (13 px, text-3). Replaced by `error` while there is one. */
  help?: ReactNode;
  /** What to enter, not what went wrong; shown with an icon and wired to the control as invalid. */
  error?: ReactNode;
  className?: string;
  /** Spread the props onto the one control: `{(c) => <Input {...c} />}`. */
  children: (control: FieldControlProps) => ReactNode;
};

/** An error line: alert icon, then a message that says how to fix it. For a control Field cannot wrap (a grid row). */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-center gap-1.5 text-meta font-bold text-err-text">
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="size-4 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <circle cx="8" cy="8" r="6.25" />
        <path d="M8 4.75v4M8 11v.25" />
      </svg>
      {children}
    </p>
  );
}

/** Credalent Design System field: label above, the control, a help line, an error line wired by aria-describedby. */
export function Field({ label, optional, help, error, className, children }: FieldProps) {
  const id = useId();
  // The error replaces the help line (DESIGN.md Forms), so only one of them is on the page and described.
  const describedBy = error ? `${id}-error` : help ? `${id}-help` : '';
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id}>
        {label}
        {optional && (
          <>
            {' '}
            <span className="font-normal">{optional}</span>
          </>
        )}
      </Label>
      {children({
        id,
        ...(describedBy && { 'aria-describedby': describedBy }),
        ...(error && { 'aria-invalid': true as const }),
      })}
      {help && !error && (
        <p id={`${id}-help`} className="text-meta text-text-3">
          {help}
        </p>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}
