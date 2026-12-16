// A job's seniority (AIV-P1-556): two separate ladders, never one, so a Staff engineer is not read as a step below a
// Manager. It shapes the draft's proposed levels only: ranking never reads it (AGENTS.md 1.5, 1.6).
import { z } from 'zod';

// shortcut: the levels are code, not master data; move them into the catalogue when an operator needs a level above
// Director or a workspace its own ladder (AIV-P1-559).
export const SENIORITY_LEVELS = {
  individual: ['entry', 'junior', 'mid', 'senior', 'staff', 'principal'],
  management: ['lead', 'manager', 'senior_manager', 'director'],
} as const;

export type SeniorityTrack = keyof typeof SENIORITY_LEVELS;
export const SENIORITY_TRACKS = Object.keys(SENIORITY_LEVELS) as SeniorityTrack[];
export type SeniorityLevel = (typeof SENIORITY_LEVELS)[SeniorityTrack][number];

/** A track and one of its own levels: "manager" on the individual track is refused. */
export const senioritySchema = z
  .strictObject({
    track: z.enum(SENIORITY_TRACKS as [SeniorityTrack, ...SeniorityTrack[]]),
    level: z.string(),
  })
  .refine((s) => (SENIORITY_LEVELS[s.track] as readonly string[]).includes(s.level), { path: ['level'] })
  .transform((s) => s as Seniority);

export type Seniority = { readonly track: SeniorityTrack; readonly level: SeniorityLevel };

const TRACK_NAMES: Record<SeniorityTrack, string> = {
  individual: 'individual contributor',
  management: 'management',
};

/** "Senior manager (management)": the words the draft prompt reads; the page shows its own translated words. */
export const seniorityWords = ({ track, level }: Seniority): string =>
  `${level.charAt(0).toUpperCase()}${level.slice(1).replaceAll('_', ' ')} (${TRACK_NAMES[track]})`;
