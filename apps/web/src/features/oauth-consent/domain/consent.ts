import { SCOPES } from '@credalent/identity';
import { z } from 'zod';

// The consent page's choices (AIV-P1-417). Pure: no React, no I/O (ADR-003). Named apart from the authorize request's
// own fields, so a client's `scope` parameter can never stand in for the person's choice.

/** The form fields the person fills in, never part of the authorize request posted back. */
export const CHOICE_FIELDS = ['grant_scope', 'grant_workspace'] as const;

const choice = z.object({
  // Anything but a known scope is read only, the default.
  scope: z.enum(SCOPES).catch('read'),
  workspace: z.uuid().optional().catch(undefined),
});

/** The posted choice: the scope (read only unless the person chose more) and the workspace id, when one was posted. */
export const parseGrantChoice = (form: FormData) =>
  choice.parse({
    scope: form.get('grant_scope') ?? undefined,
    workspace: form.get('grant_workspace') ?? undefined,
  });
