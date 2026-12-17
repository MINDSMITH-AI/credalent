import type { LibraryErrorCode } from '@credalent/jobs';

/** What a library save answers the page: done (with the id it made), or the rule it broke. Never the refused text. */
export type Outcome = { ok: true; id?: string } | { ok: false; error: LibraryErrorCode | 'invalid' };

/** Why a form's save did not go through: a rule, or a failure to reach the server. */
export type Refusal = Extract<Outcome, { ok: false }>['error'] | 'failed';

/** "Leave without saving?": the guard a page form shares (`useLeaveGuard`). */
export type LeaveGuard = { asking: boolean; onKeepEditing: () => void; onDiscard: () => void };
