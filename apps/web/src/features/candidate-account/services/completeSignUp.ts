'use server';

import { CandidateAccountError } from '@credalent/candidate-accounts';
import { log } from '@credalent/observability';
import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { signInHref } from '@/features/candidate-sign-in/domain/candidateSignIn.ts';
import { getCandidateAccounts } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { getCatalogue } from '@/server/jobs';
import { sessionEntry } from '@/server/publicEntry';
import { countSignUp } from '@/server/visits';
import { parseSignUpForm, signUpNext, type SignUpState } from '../domain/signup.ts';

/**
 * Candidate session only: records the full name and work type on the signed-in candidate's account and lands where the
 * candidate was going (the sanitised `next`), else My applications. The account is always the session user's, never
 * an id from the form.
 */
export const completeSignUp = sessionEntry(
  "records the signed-in candidate's own name and work type on their account",
  async (_previous: SignUpState, form: FormData): Promise<SignUpState> => {
    // Before the input is read: no email or name is touched while the pilot runs (AIV-P2-094).
    candidateSite();
    const userId = await getCandidateSessionUserId();
    if (!userId) redirect(signInHref(signUpNext(form.get('next'))));
    let catalogue;
    try {
      catalogue = await getCatalogue().getPublishedCatalogue();
    } catch (error) {
      log.error(
        { area: 'candidate-signup', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'catalogue',
      );
      const values = { fullName: String(form.get('fullName') ?? ''), workType: String(form.get('workType') ?? '') };
      return { errors: {}, failed: true, values };
    }
    const parsed = parseSignUpForm(form, catalogue);
    if (!('input' in parsed)) return parsed;
    const accounts = getCandidateAccounts();
    try {
      await accounts.withAccount(userId, (ctx) => accounts.signUp(ctx, parsed.input));
      // Once an account: a second sign-up is refused above (AIV-P2-224).
      await countSignUp('candidate');
    } catch (error) {
      // Signed up already (another tab, a double submit): nothing changed, so carry on to where they were going.
      if (!(error instanceof CandidateAccountError && error.code === 'already_signed_up')) {
        // The name only: a database error's detail can repeat the full name (AGENTS.md 1.2).
        log.error(
          { area: 'candidate-signup', 'error.type': error instanceof Error ? error.name : 'unknown' },
          'failed',
        );
        return { errors: {}, failed: true, values: parsed.input };
      }
    }
    // A sanitised candidate path, which typed routes cannot see.
    redirect(signUpNext(form.get('next')) as Route);
  },
);
