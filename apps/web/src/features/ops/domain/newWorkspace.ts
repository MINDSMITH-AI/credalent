// "Create workspace" on the console (AIV-P5-056). Pure: no React, no I/O (ADR-003).
import { TRIAL_LENGTH_DAYS, TRIAL_SEATS, WORKSPACE_TYPES, type WorkspaceType } from '@credalent/workspaces';
import { z } from 'zod';

export { TRIAL_LENGTH_DAYS, TRIAL_SEATS, WORKSPACE_TYPES };

/** `requestKey` becomes the workspace's id, so a second send creates nothing. */
export const newWorkspaceSchema = z.object({
  requestKey: z.uuid(),
  name: z.string().trim().min(1).max(200),
  type: z.enum(WORKSPACE_TYPES),
  adminEmail: z.string().trim().pipe(z.email().max(254)),
});
export type NewWorkspaceRequest = z.input<typeof newWorkspaceSchema>;

export type NewWorkspaceErrors = { name?: 'required' | 'taken'; adminEmail?: 'invalid' };

export function newWorkspaceErrors(request: NewWorkspaceRequest): NewWorkspaceErrors {
  const checked = newWorkspaceSchema.safeParse(request);
  const failed = new Set(checked.success ? [] : checked.error.issues.map((issue) => issue.path[0]));
  return {
    ...(failed.has('name') && { name: 'required' as const }),
    ...(failed.has('adminEmail') && { adminEmail: 'invalid' as const }),
  };
}

export type NewWorkspaceView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  onNameChange: (name: string) => void;
  type: WorkspaceType;
  onTypeChange: (type: WorkspaceType) => void;
  adminEmail: string;
  onAdminEmailChange: (email: string) => void;
  errors: NewWorkspaceErrors;
  previewing: boolean;
  /** The name is being checked: it cannot be edited under the check. */
  checking: boolean;
  onBack: () => void;
  /** Resolves to `false` while there is more to do (the card stays open). */
  onConfirm: () => Promise<boolean | void>;
  /** The workspace just created; `link` is set where the invitation email is not sent. Null before. */
  done: { name: string; link: string | null; emailed: boolean } | null;
};
