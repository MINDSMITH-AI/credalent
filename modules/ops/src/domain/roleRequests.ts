// The website's role requests (AIV-P5-016): a prospective recruiter's own words, kept for operators to work through.
// Never a candidate's data. Pure: no I/O.

export const ROLE_REQUEST_STATUSES = ['open', 'handled', 'declined'] as const;
export type RoleRequestStatus = (typeof ROLE_REQUEST_STATUSES)[number];

/** How long a request is kept, whatever its status. A proposal in the ticket: the owner decides. */
export const ROLE_REQUEST_RETENTION_DAYS = 180;
export const DECLINE_NOTE_MIN = 10;

export type NewRoleRequest = { name: string; email: string; role: string; note: string | null };
export type RoleRequestRecord = NewRoleRequest & { id: string; status: RoleRequestStatus; receivedAt: Date };

/** The request is not open any more (or never was), or the decline note is too short. */
export class RoleRequestError extends Error {
  readonly code: 'not_open' | 'note_required';
  constructor(code: 'not_open' | 'note_required') {
    super(code);
    this.code = code;
    this.name = 'RoleRequestError';
  }
}
