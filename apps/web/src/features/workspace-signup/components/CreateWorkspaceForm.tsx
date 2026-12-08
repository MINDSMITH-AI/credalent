// Deviation (AIV-P1-060): the optional "Tell us what you hire for" field after "Something else" is not on the artboard (ticket copy).
// Deviation (AIV-P1-165 §15): "workspace" is explained in plain words under the company field, which the artboard does not.
import type { FormEvent } from 'react';
import { Button, Input, Label, Select } from '@credalent/ui';
import type { CreateWorkspaceState } from '../domain/signup.ts';

export type CreateWorkspaceLabels = {
  company: string;
  optional: string;
  companyHint: string;
  hiringFocus: string;
  choose: string;
  submit: string;
  failed: string;
  hiringFocusOther: string;
  hiringFocusOtherTooLong: string;
};

type CreateWorkspaceFormProps = {
  action: (form: FormData) => void;
  state: CreateWorkspaceState;
  pending: boolean;
  /** Each hiring focus with its label, already translated. */
  focusOptions: readonly { value: string; label: string }[];
  labels: CreateWorkspaceLabels;
  /** The chosen focus and the "Something else" text, held by the controller. */
  focus: string;
  setFocus: (focus: string) => void;
  other: string;
  setOther: (text: string) => void;
  otherTooLong: boolean;
  onSubmit: (event: FormEvent) => void;
};

// shortcut: no "In-house team or agency?" choice; every workspace starts in-house and an admin makes it an agency with
// setWorkspaceType (AIV-P0-906). Add the choice here once a ticket asks for it on sign-up.
/**
 * "Create your workspace" for a signed-in user with no workspace (SignUp artboard, AIV-P1-001, AIV-P1-068): the page's
 * primary action, under its title (AIV-P1-165). Deviations from the artboard: no name, email or password (the sign-in
 * tenant holds them, AIV-P0-009); Company and the hiring focus are optional and the company is pre-filled from a work
 * email's domain (AIV-P1-165); the button reads "Create your workspace", since a job is added only after an operator
 * approves the workspace (AIV-P2-039).
 */
export function CreateWorkspaceForm({
  action,
  state,
  pending,
  focusOptions,
  labels,
  focus,
  setFocus,
  other,
  setOther,
  otherTooLong,
  onSubmit,
}: CreateWorkspaceFormProps) {
  return (
    <div className="flex flex-col gap-4">
      {state.error && (
        <p role="alert" className="text-body text-text">
          {labels.failed}
        </p>
      )}
      {/* Keyed on the result, so a failed submit shows the fields again with what was typed. */}
      <form key={JSON.stringify(state)} action={action} onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="create-workspace-company">
            {labels.company} <span className="ms-1 font-normal text-text-2">{labels.optional}</span>
          </Label>
          <Input
            id="create-workspace-company"
            name="company"
            autoComplete="organization"
            maxLength={200}
            defaultValue={state.values.company}
            className="min-h-11"
            aria-describedby="create-workspace-company-hint"
          />
          <p id="create-workspace-company-hint" className="text-meta text-text-2">
            {labels.companyHint}
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="create-workspace-focus">
            {labels.hiringFocus} <span className="ms-1 font-normal text-text-2">{labels.optional}</span>
          </Label>
          <Select
            id="create-workspace-focus"
            name="hiringFocus"
            value={focus}
            onChange={(event) => setFocus(event.target.value)}
            className="min-h-11"
          >
            <option value="">{labels.choose}</option>
            {focusOptions.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        {/* AIV-P1-060: only for "Something else"; sent only then, since a hidden field is not in the form. */}
        {focus === 'other' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-workspace-focus-other">
              {labels.hiringFocusOther} <span className="ms-1 font-normal text-text-2">{labels.optional}</span>
            </Label>
            <Input
              id="create-workspace-focus-other"
              name="hiringFocusOther"
              value={other}
              onChange={(event) => setOther(event.target.value)}
              className="min-h-11"
              aria-invalid={otherTooLong || undefined}
              aria-describedby={otherTooLong ? 'create-workspace-focus-other-error' : undefined}
            />
            {otherTooLong && (
              <p id="create-workspace-focus-other-error" role="alert" className="text-meta text-err-text">
                {labels.hiringFocusOtherTooLong}
              </p>
            )}
          </div>
        )}
        <Button type="submit" variant="primary" size="large" disabled={pending}>
          {labels.submit}
        </Button>
      </form>
    </div>
  );
}
