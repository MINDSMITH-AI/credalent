import type { HistoryStep, Rating } from '@credalent/assessment';
import type { Strength } from '@credalent/evidence';
import type { Interview } from '@credalent/interviews';

/** An interview's round as the history names it: the plan's name, else "Round N" (AIV-P2-095). */
export type RoundRef = Pick<Interview, 'round' | 'roundName'>;
import { z } from 'zod';
import { profileHref } from './profile.ts';

export const historyInput = z.object({ candidateId: z.uuid(), jobId: z.uuid() });

/** Who made a change: Credalent (the worker), the signed-in member, or another member by name. */
export type Actor = { kind: 'credalent' } | { kind: 'you' } | { kind: 'member'; name: string };

/**
 * "Interview history and score changes" (AIV-P1-046) as the browser shows it, newest first: plain data, ISO times.
 * A competency is its rubric name, or null when it is not in the approved rubric version.
 */
export type HistoryView = (
  | {
      kind: 'assessed';
      at: string;
      actor: Actor;
      from: number | null;
      to: number;
      /** Why it was assessed again (AIV-P1-172): new evidence, a comparison of sources, a new scoring guide version. */
      cause: 'evidence' | 'contradiction' | 'rubric' | null;
    }
  | {
      kind: 'interview';
      /** The interview's opaque id: a later rating of the same interview replaces its own. */
      interviewId: string;
      at: string;
      actor: Actor;
      /** Null for an interview the member may not open (an interviewer sees only their own). */
      round: RoundRef | null;
      from: number;
      to: number;
      /** "Up to N if claims hold" before the interview; null on an entry from before it was audited (AIV-P1-472). */
      fromUpper: number | null;
      changes: {
        competencyId: string;
        name: string | null;
        from: Strength | null;
        to: Strength | null;
        rating: Rating | null;
        note: string | null;
      }[];
    }
)[];

type InterviewStep = Extract<HistoryView[number], { kind: 'interview' }>;

/**
 * An interview that lifted the backed score above the earlier "up to N" (AIV-P1-472): the earlier range counted the
 * claims only, and the interview added evidence of its own. Null when the score stayed within it or it is not known.
 */
export const aboveRange = (step: InterviewStep) =>
  step.fromUpper !== null && step.to > step.fromUpper ? { from: step.from, to: step.to, upper: step.fromUpper } : null;

/** An interviewer's "Not shown" (AIV-P1-473): their finding on a competency, never the candidate's claim. */
export type Finding = { round: RoundRef | null; actor: Actor; note: string | null };

/**
 * Each competency's Not shown findings, newest first, from the interview steps of the history. The latest rating per
 * interview and competency stands (AIV-P1-117): a Not shown the same interview later rated again is no finding.
 */
export function findingsOf(history: HistoryView | null | undefined): ReadonlyMap<string, Finding[]> {
  const found = new Map<string, Finding[]>();
  const rated = new Set<string>();
  for (const step of history ?? [])
    if (step.kind === 'interview')
      for (const c of step.changes) {
        const key = `${step.interviewId}:${c.competencyId}`;
        if (rated.has(key)) continue;
        rated.add(key);
        if (c.rating === 'not_shown')
          found.set(c.competencyId, [
            ...(found.get(c.competencyId) ?? []),
            { round: step.round, actor: step.actor, note: c.note },
          ]);
      }
  return found;
}

/** The steps with names: the rubric's for competencies, the interviews' rounds and the members' names by user id. */
export function historyView(
  steps: readonly HistoryStep[],
  lookups: {
    names: ReadonlyMap<string, string>;
    rounds: ReadonlyMap<string, RoundRef>;
    members: ReadonlyMap<string, string>;
    you: string;
  },
): HistoryView {
  const actor = (id: string | null): Actor =>
    id === null
      ? { kind: 'credalent' }
      : id === lookups.you
        ? { kind: 'you' }
        : { kind: 'member', name: lookups.members.get(id) ?? '' };
  return steps.map((step) =>
    step.kind === 'assessed'
      ? {
          kind: 'assessed',
          at: step.at.toISOString(),
          actor: actor(step.actorId),
          from: step.from,
          to: step.to,
          cause: step.cause,
        }
      : {
          kind: 'interview',
          interviewId: step.interviewId,
          at: step.at.toISOString(),
          actor: actor(step.actorId),
          round: lookups.rounds.get(step.interviewId) ?? null,
          from: step.from,
          to: step.to,
          fromUpper: step.fromUpper,
          changes: step.changes.map((c) => ({
            competencyId: c.competencyId,
            name: lookups.names.get(c.competencyId) ?? null,
            from: c.from,
            to: c.to,
            rating: c.rating,
            note: c.note,
          })),
        },
  );
}

/** How the candidate stands on one job: not assessed before a rubric is approved, and not everyone is scored yet. */
export type RoleFit =
  | { status: 'awaiting_rubric' }
  | { status: 'not_scored' }
  /** Removed from that job (AIV-P1-465), or withdrawn by the candidate (AIV-P3-014): no position there. */
  | { status: 'removed' | 'withdrawn' }
  | {
      status: 'scored';
      rank: number;
      /** A shared claims-only band's last position: "tied rank 3–5 of 21" (AIV-P1-277, AIV-P1-278). */
      tiedTo?: number;
      ranked: number;
      /** Of those, the people with no assessment yet: "· 3 not assessed yet" (AIV-P1-488). */
      notAssessed: number;
      backedScore: number;
      upperBound: number;
      meetsNeed: number;
      competencyCount: number;
    };

/** "Across your jobs" (AIV-P1-046): every job the member may see that the person applied to. */
export type RolesView = {
  /** How many jobs the member may see: "They applied to 2 of your 5." */
  total: number;
  /** The jobs they have a live application on (AIV-P1-527): a removed or withdrawn one is listed but not counted. */
  applied: number;
  jobs: { jobId: string; title: string; href: string; fit: RoleFit; best: boolean }[];
};

/**
 * The jobs in the order given; with two or more scored, the highest backed score (first on a tie) is "best fit", and
 * only above 0: a claim never makes a best fit (AIV-P1-278, AGENTS.md 1.6).
 */
export function rolesView(
  candidateId: string,
  total: number,
  jobs: readonly { jobId: string; title: string; fit: RoleFit }[],
  applied: number = jobs.length,
): RolesView {
  const scored = jobs.filter((j) => j.fit.status === 'scored');
  const best = scored.length < 2 ? null : scored.reduce((a, b) => (backed(b) > backed(a) ? b : a));
  // SAFETY: at a backed score of 0 no job is "best fit".
  const top = best && backed(best) > 0 ? best : null;
  return {
    total,
    applied,
    jobs: jobs.map((j) => ({ ...j, href: profileHref(candidateId, j.jobId), best: j === top })),
  };
}

const backed = (j: { fit: RoleFit }) => (j.fit.status === 'scored' ? j.fit.backedScore : -1);
