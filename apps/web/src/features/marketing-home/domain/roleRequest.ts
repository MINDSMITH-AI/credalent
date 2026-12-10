import { z } from 'zod';

// AIV-P5-014: "Tell us the role you need" under the role families table. The server action validates with this schema.

export const ROLE_REQUEST_NOTE_MAX = 2000;

/**
 * What a visitor sends. `website` is the hidden honeypot a person never sees: filled, the request is accepted silently
 * and nothing is sent. The address is lower-cased, so one address is one limit however it is typed.
 */
const roleRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  role: z.string().trim().min(1).max(200),
  note: z
    .string()
    .trim()
    .max(ROLE_REQUEST_NOTE_MAX)
    .optional()
    .transform((note) => note || null),
  website: z.string().optional(),
});
export type RoleRequest = z.infer<typeof roleRequestSchema>;

export type RoleRequestField = 'name' | 'email' | 'role' | 'note';

/** What sending did; `invalid` names the fields at fault, never their values. */
export type RoleRequestResult =
  { status: 'sent' | 'limited' | 'failed' } | { status: 'invalid'; fields: RoleRequestField[] };

const FIELDS: readonly string[] = ['name', 'email', 'role', 'note'] satisfies RoleRequestField[];

/** The parsed request, or the fields at fault. */
export function parseRoleRequest(
  input: unknown,
): { ok: true; request: RoleRequest } | { ok: false; fields: RoleRequestField[] } {
  const parsed = roleRequestSchema.safeParse(input);
  if (parsed.success) return { ok: true, request: parsed.data };
  const fields = parsed.error.issues.map((issue) => String(issue.path[0])).filter((key) => FIELDS.includes(key));
  return { ok: false, fields: [...new Set(fields)] as RoleRequestField[] };
}
