'use server';

import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { authConfigured, getIdentity } from '@/server/auth';
import { publicEntry } from '@/server/publicEntry';
import { safeNext, signInHref, signUpPath } from '../domain/signIn';
import { emailCheckAllowed } from './limit.ts';
import { startSignIn } from './startSignIn.ts';

/**
 * The sign-in page's first step (AIV-P1-531): an address that has an account goes to the tenant's sign-in; one that has none goes to the create-workspace page, so nobody picks between the two. Google and "Forgot password?"
 * skip the check.
 * Account enumeration: this tells a caller whether an address has an account, and only that (no body, no log). It is
 * limited to 10 asks a minute per address; past it the caller is sent to the tenant like an existing account, which
 * answers nothing. shortcut: the limit is per replica and in memory (rateLimit.ts); move it to the edge with the WAF.
 */
export const continueWithEmail = publicEntry(
  'asks whether an email has an account, then starts the sign-in or sends to sign-up; there is no session yet',
  async (form: FormData): Promise<void> => {
    if (form.get('method') !== 'password' || !authConfigured()) return startSignIn(form);
    const next = safeNext(form.get('next'));
    const email = z.email().safeParse(form.get('email'));
    if (!email.success) redirect(signInHref(next) as Route);
    if ((await emailCheckAllowed()) && !(await getIdentity().emailExists(email.data)))
      redirect(signUpPath(next) as Route);
    // The address decided the route here and goes no further: ops.spec's guard keeps every email out of request URLs, and a
    // `login_hint` would put it in the tenant's authorize URL. shortcut: the tenant asks for the email again; send the
    // hint (and relax that guard for the tenant's origin) only on the owner's word.
    form.delete('email');
    return startSignIn(form);
  },
);
