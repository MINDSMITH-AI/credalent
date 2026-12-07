// The times a recruiter offers a candidate to choose from by a signed link (AIV-P1-312). Pure.

/** The most times one offer holds. */
export const OFFER_TIMES_MAX = 3;

const OFFER_DAYS = 7;

/** How the candidate gets the link: Credalent's email, or a link the recruiter copies and sends. */
export const OFFER_CHANNELS = ['email', 'link'] as const;
export type OfferChannel = (typeof OFFER_CHANNELS)[number];

/**
 * An interview's one offer: a new one replaces it, so the old link opens nothing. It books nothing and holds no time on
 * any calendar. It closes by itself once the interview has a time, has started or is cancelled.
 */
export type TimeOffer = {
  /** Made with the preview, so a repeated confirm is the same offer: the cause of its emails. */
  id: string;
  workspaceId: string;
  interviewId: string;
  /** Who will interview at the chosen time. */
  interviewerUserId: string;
  /** Soonest first. */
  times: Date[];
  /** SHA-256 of the link's token; the token itself is never stored. */
  tokenHash: string;
  channel: OfferChannel;
  offeredBy: string;
  createdAt: Date;
  expiresAt: Date;
  /** When the candidate chose one of the times; null before. */
  pickedAt: Date | null;
  /** When its email came back as not delivered; null while none did. */
  undeliveredAt: Date | null;
};

/**
 * Whether the candidate can still be interviewed: not once the job is closed, or they withdrew or were not advanced. A null
 * application was emptied by a duplicate merge (AIV-P1-018): its own stage says nothing about the person any more.
 */
export const takesInterviews = ({ job, application }: { job: string; application: string | null }) =>
  job !== 'closed' && application !== 'withdrawn' && application !== 'not_advanced';

/** 7 days after `now`, or the last offered time if that is sooner (default of 7 Dec 2026, for the owner to change). */
export const offerExpiry = (times: Date[], now: Date) =>
  new Date(Math.min(now.getTime() + OFFER_DAYS * 86_400_000, Math.max(...times.map((t) => t.getTime()))));

/** The candidate's page for an offer: the random token only (AGENTS.md 1.2). */
export const pickPath = (token: string) => `/pick/${token}`;
