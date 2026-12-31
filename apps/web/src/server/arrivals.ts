import 'server-only';
import { env } from './env';

/** An application that came in too long ago for its CV's read to be still on its way (AIV-P1-705). */
export const arrivedTooLongAgo = (receivedAt: Date) =>
  receivedAt.getTime() < Date.now() - env().CV_PARSE_STUCK_MINUTES * 60_000;
