// Landing artboard, the "This list is a start." row: its secondary button "Tell us the role you need" with the arrow.
// Deviations: the artboard's button links to SignUp; here it opens a short form in a dialog (AIV-P5-014), which no
// artboard draws, so the dialog is the shared Dialog with the shared fields. The arrow's hover nudge runs 150 ms
// (DESIGN.md motion), not the artboard's 250 ms. The row's line says "job families", not the artboard's "role
// families": the product's term since #1269.
import type { FormEvent } from 'react';
import { ArrowRightIcon, Button, Dialog, DialogClose, DialogFooter, Input, Label, Textarea } from '@credalent/ui';
import { ROLE_REQUEST_NOTE_MAX, type RoleRequestField, type RoleRequestResult } from '../domain/roleRequest.ts';

export type RoleRequestLabels = {
  button: string;
  title: string;
  description: string;
  close: string;
  name: string;
  email: string;
  role: string;
  rolePlaceholder: string;
  note: string;
  optional: string;
  honeypot: string;
  send: string;
  sent: string;
  limited: string;
  failed: string;
  errors: Record<RoleRequestField, string>;
};

export type RoleRequestDialogProps = {
  labels: RoleRequestLabels;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  result: RoleRequestResult | null;
  pending: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

const FIELDS = [
  { key: 'name', type: 'text', autoComplete: 'name' },
  { key: 'email', type: 'email', autoComplete: 'email' },
  { key: 'role', type: 'text', autoComplete: 'off' },
] as const;
const errorId = (key: RoleRequestField) => `role-request-${key}-error`;

/** "Tell us the role you need" and its form (AIV-P5-014): name, work email, role and an optional note. */
export function RoleRequestDialog({ labels, open, onOpenChange, result, pending, onSubmit }: RoleRequestDialogProps) {
  const invalid = new Set(result?.status === 'invalid' ? result.fields : []);
  const refused = result?.status === 'limited' || result?.status === 'failed' ? labels[result.status] : null;
  const error = (key: RoleRequestField) =>
    invalid.has(key) && (
      <p id={errorId(key)} role="alert" className="text-meta text-err-text">
        {labels.errors[key]}
      </p>
    );
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={labels.title}
      description={labels.description}
      closeLabel={labels.close}
      trigger={
        <Button className="group">
          {labels.button}
          <ArrowRightIcon className="size-4 transition-transform duration-motion ease-case group-hover:translate-x-0.75 motion-reduce:transition-none rtl:-scale-x-100" />
        </Button>
      }
    >
      {result?.status === 'sent' ? (
        <>
          {/* Focused when it appears: the Send button it replaces had focus, and a filled live region is not always read. */}
          <output ref={(el) => el?.focus()} tabIndex={-1} className="block pb-4 text-body text-text">
            {labels.sent}
          </output>
          <DialogFooter
            main={
              <DialogClose asChild>
                <Button variant="primary">{labels.close}</Button>
              </DialogClose>
            }
          />
        </>
      ) : (
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          {FIELDS.map(({ key, type, autoComplete }) => (
            <div key={key} className="flex flex-col gap-2">
              <Label htmlFor={`role-request-${key}`}>{labels[key]}</Label>
              <Input
                id={`role-request-${key}`}
                name={key}
                type={type}
                autoComplete={autoComplete}
                maxLength={200}
                required
                placeholder={key === 'role' ? labels.rolePlaceholder : undefined}
                aria-invalid={invalid.has(key) || undefined}
                aria-describedby={invalid.has(key) ? errorId(key) : undefined}
              />
              {error(key)}
            </div>
          ))}
          <div className="flex flex-col gap-2">
            <Label htmlFor="role-request-note">
              {labels.note} <span className="ms-1 font-normal text-text-2">{labels.optional}</span>
            </Label>
            <Textarea
              id="role-request-note"
              name="note"
              maxLength={ROLE_REQUEST_NOTE_MAX}
              aria-invalid={invalid.has('note') || undefined}
              aria-describedby={invalid.has('note') ? errorId('note') : undefined}
            />
            {error('note')}
          </div>
          {/* The honeypot: off-screen and out of the tab order, so only a bot fills it. */}
          <div aria-hidden="true" className="absolute -start-[9999px] size-px overflow-hidden">
            <label htmlFor="role-request-website">{labels.honeypot}</label>
            <input id="role-request-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
          </div>
          <DialogFooter
            main={
              <Button type="submit" variant="primary" disabled={pending}>
                {labels.send}
              </Button>
            }
          >
            {refused && (
              <p role="alert" className="w-full text-meta text-err-text">
                {refused}
              </p>
            )}
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}
