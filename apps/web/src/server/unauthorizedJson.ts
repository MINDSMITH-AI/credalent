import 'server-only';
import { getSessionUserId } from './auth';

/** The answer of a route handler called with no session (AIV-P1-346): 401 JSON, never a redirect, naming nothing. */
export const unauthorizedJson = (): Response => Response.json({ error: 'unauthorized' }, { status: 401 });

/** True when the request has a recruiter session; a handler answers `unauthorizedJson()` when it does not. */
export const hasSession = async (): Promise<boolean> => (await getSessionUserId()) !== null;
