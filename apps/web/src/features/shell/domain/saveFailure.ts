/**
 * Why a server action the browser awaited threw instead of answering (AIV-P2-064): `forbidden()` reaches the client as
 * an error with this digest; anything else (network, a crash) is a plain failure. The value is the message key under
 * `access`. The form that called it keeps what was typed.
 */
export type SaveFailure = 'saveForbidden' | 'saveFailed';

/** True for the error `forbidden()` throws, which `inActiveWorkspace` and `workspaceAction` raise on a refusal. */
export const isForbidden = (error: unknown): boolean =>
  (error as { digest?: unknown } | null)?.digest === 'NEXT_HTTP_ERROR_FALLBACK;403';

export const saveFailure = (error: unknown): SaveFailure => (isForbidden(error) ? 'saveForbidden' : 'saveFailed');

/**
 * The 403 page at a path that names nothing (app/no-access). A refused `<form action>` or unawaited transition never
 * shows what `forbidden()` throws, but always follows an action's redirect: such an action redirects here instead
 * (AIV-P1-298, AIV-P1-301).
 */
export const NO_ACCESS = '/no-access';
