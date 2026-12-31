import 'server-only';
import { env } from './env';

/** An application that came in too long ago for its CV's read to be still on its way (AIV-P1-705). */
// shortcut: the ranking, the profile and Evidence pass `receivedAt`, the application's first arrival, while the Inbox takes
// the newest one that carried a CV, so someone whose first arrival had no file can read "CV not read yet" there at once
// while the Inbox says "Reading CV…", until the worker takes it; list the newest CV arrival's time in intake if
// recruiters see the two disagree.
export const arrivedTooLongAgo = (receivedAt: Date) =>
  receivedAt.getTime() < Date.now() - env().CV_PARSE_STUCK_MINUTES * 60_000;
