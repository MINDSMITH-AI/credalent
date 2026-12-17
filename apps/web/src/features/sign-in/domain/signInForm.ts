import { z } from 'zod';
import { safeNext } from './signIn.ts';

// Apart from signIn.ts, which browser code imports: zod there was shipped to and run on every public page (AIV-P5-006).

// Email with password (the recruiter user flow) and Google (direct, AIV-P0-928). A user flow has one email method
// (password, not one-time code), and Microsoft accounts cannot be added to it yet (docs/runbooks/recruiter-sign-in.md). `reset`
// is "Forgot password?": the same user flow, whose own "Forgot password?" link runs the tenant's password reset.
const METHODS = ['password', 'google', 'reset'] as const;

const signInForm = z
  .object({
    method: z.enum(METHODS),
    // A bad email only loses the hint; the tenant's page asks for it again.
    email: z.email().optional().catch(undefined),
    next: z.unknown().transform(safeNext),
    remember: z.unknown().transform((value) => value === 'on'),
  })
  // "Forgot password?" sends no email to the tenant (no login_hint in a URL, AGENTS.md 1.2).
  .transform((form) => (form.method === 'reset' ? { ...form, email: undefined } : form));

/** The posted sign-in form, validated (AGENTS.md 3.7). Throws on an unknown method. */
export const parseSignInForm = (form: FormData) =>
  signInForm.parse({
    method: form.get('method'),
    email: form.get('email') || undefined,
    next: form.get('next'),
    remember: form.get('remember'),
  });
