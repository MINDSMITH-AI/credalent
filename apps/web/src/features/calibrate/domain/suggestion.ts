import type { RubricSuggestion } from '@credalent/assessment';
import { z } from 'zod';

/**
 * "Suggested scoring guide change" on Calibrate (AIV-P2-072), as the page shows it: `loading` while the server reads
 * the reasons; `none` ("No scoring guide change suggested."); `suggested` with the competencies raised and lowered, the
 * views it cites, how many of them an AI drafted, and each cited candidate's rank now and under the change; `proposed`
 * with the hiring owner's name (null: the job has none) and `kept` once a person chose.
 */
export type SuggestionView =
  | { status: 'loading' }
  | { status: 'none' }
  | {
      status: 'suggested';
      rubricVersionId: string;
      version: number;
      raised: { name: string; from: number; to: number }[];
      lowered: { name: string; points: number }[];
      weights: { competencyId: string; from: number; to: number }[];
      views: { candidateId: string; userId: string }[];
      drafted: number;
      moves: { name: string | null; from: number; to: number }[];
      topThreeSame: boolean;
    }
  | { status: 'proposed'; version: number; inForce: number; owner: string | null }
  | { status: 'kept'; version: number };

export type SuggestionController = {
  view: SuggestionView;
  /** The choice being sent, so both buttons wait for it. */
  pending: boolean;
  /** The last choice that was not recorded; the suggestion stays so the person can try again. */
  error: 'stale' | 'failed' | null;
  onPropose(): void;
  onKeep(): void;
};

/** The page's view of assessment's suggestion; `names` are intake's display names, `owner` the job's hiring owner. */
export function suggestionView(
  s: RubricSuggestion,
  names: ReadonlyMap<string, string | null>,
  owner: string | null,
): SuggestionView {
  if (s.status === 'none') return { status: 'none' };
  if (s.status === 'kept') return s;
  if (s.status === 'proposed') return { ...s, owner };
  return {
    status: 'suggested',
    rubricVersionId: s.rubricVersionId,
    version: s.version,
    raised: s.weights.filter((w) => w.to > w.from).map(({ name, from, to }) => ({ name, from, to })),
    lowered: s.weights.filter((w) => w.to < w.from).map(({ name, from, to }) => ({ name, points: from - to })),
    weights: s.weights.map(({ competencyId, from, to }) => ({ competencyId, from, to })),
    views: s.views,
    drafted: s.drafted,
    moves: s.moves.map(({ candidateId, from, to }) => ({ name: names.get(candidateId) ?? null, from, to })),
    topThreeSame: s.topThreeSame,
  };
}

/**
 * "Propose as scoring guide version N" as the browser sends it: ids and whole percentages, checked again by assessment
 * (`proposalInput`, with the totals and limits). Its own schema: the module's is a value export, which would bring the
 * module's contracts into the browser bundle (see calibrate.ts).
 */
export const proposeSchema = z.strictObject({
  jobId: z.uuid(),
  rubricVersionId: z.uuid(),
  weights: z
    .array(z.strictObject({ competencyId: z.uuid(), from: z.int().min(1).max(100), to: z.int().min(1).max(100) }))
    .min(2)
    .max(3),
  views: z
    .array(z.strictObject({ candidateId: z.uuid(), userId: z.uuid() }))
    .min(1)
    .max(60),
});
export type ProposeInput = z.infer<typeof proposeSchema>;

/** "Keep version N": the job and the version kept. */
export const keepSchema = z.strictObject({ jobId: z.uuid(), rubricVersionId: z.uuid() });

/** `stale`: the scoring guide changed since the suggestion (another version open, or approved). */
export type Failure = { ok: false; error: 'stale' | 'failed' };
export type ProposeResult = { ok: true; version: number; owner: string | null } | Failure;
export type KeepResult = { ok: true } | Failure;
