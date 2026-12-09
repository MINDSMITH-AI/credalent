import 'server-only';
import { redirect } from 'next/navigation';
import { NO_ACCESS, saveFailure } from '@/features/shell/domain/saveFailure.ts';

/**
 * Call first in the `catch` of a server action the browser calls as a form action or in a transition (AIV-P1-301):
 * their rejection never reaches the 403 boundary, but an action's redirect is always followed. The 403 that
 * `inActiveWorkspace` raised inside the action's own `try` becomes a redirect to the 403 page; anything else passes.
 */
export const refusedToNoAccess = (error: unknown): void => {
  if (saveFailure(error) === 'saveForbidden') redirect(NO_ACCESS);
};
