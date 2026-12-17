import { LibraryError } from '@credalent/jobs';
import { unstable_rethrow } from 'next/navigation';
import { ZodError } from 'zod';
import type { Outcome } from '../domain/outcome.ts';

export type { Outcome };

/**
 * Runs a save and turns a refusal by rule into an outcome the form shows. A refusal by role (`ForbiddenError`) and any
 * other failure are thrown, so the 403 page and the error boundary take them.
 */
export async function outcome(work: () => Promise<{ id: string } | void>): Promise<Outcome> {
  try {
    const done = await work();
    return done ? { ok: true, id: done.id } : { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof LibraryError) return { ok: false, error: error.code };
    if (error instanceof ZodError) return { ok: false, error: 'invalid' };
    throw error;
  }
}
