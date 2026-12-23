// A change of plan or seats (AIV-P5-057). Changes are only ever added: the terms on a day are the newest recorded change
// that has started, so "at the next renewal" takes effect by being read against the clock and no job runs (ADR-023
// point 4). Pure.
import type { SubscriptionPeriod } from './workspaceSubscription.ts';

export const CHANGE_WHEN = ['renewal', 'now'] as const;
export type ChangeWhen = (typeof CHANGE_WHEN)[number];

export type Terms = { planId: string; members: number };
/** `recordedOn` is the UTC day it was recorded on. */
export type Change = Terms & { effectiveOn: string; recordedOn: string };

/**
 * The first renewal after `today`, a UTC day: whole periods counted from the start day, clamped to a shorter month's last
 * day (31 January, then 28 February, then 31 March). A subscription that has not started renews first on its start day.
 */
export function renewalAfter(startsOn: string, period: SubscriptionPeriod, today: string): string {
  if (startsOn > today) return startsOn;
  const [year = 0, month = 0, day = 0] = startsOn.split('-').map(Number);
  const step = period === 'yearly' ? 12 : 1;
  for (let months = step; ; months += step) {
    const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
    const next = new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))).toISOString().slice(0, 10);
    if (next > today) return next;
  }
}

/** The terms in force on `day`. `changes` are in the order they were recorded. */
export const termsOn = (base: Terms, changes: readonly Change[], day: string): Terms => {
  const { planId, members } = changes.findLast((change) => change.effectiveOn <= day) ?? base;
  return { planId, members };
};

/**
 * The change still to come: the newest recorded one, when its day is after `today` and it changes something (a change back
 * to today's terms only cancels the one before it). An older one is superseded.
 */
export const pendingChange = (base: Terms, changes: readonly Change[], today: string): Change | null => {
  const newest = changes.at(-1);
  if (!newest || newest.effectiveOn <= today) return null;
  const now = termsOn(base, changes, today);
  return newest.planId === now.planId && newest.members === now.members ? null : newest;
};

/** The changes that were in force by `day`: one replaced before its own day came never was. */
export const appliedChanges = (changes: readonly Change[], day: string): Change[] =>
  changes.filter(
    (change, i) =>
      change.effectiveOn <= day &&
      !changes
        .slice(i + 1)
        .some((later) => later.effectiveOn <= change.effectiveOn && later.recordedOn < change.effectiveOn),
  );

/**
 * The add-ons still held on `day`: each applied change keeps only those its plan offers as add-ons, so one dropped stays
 * dropped when the workspace moves back. `offers` answers for a plan id and a feature key.
 */
export const addOnsHeld = (
  keys: readonly string[],
  changes: readonly Change[],
  day: string,
  offers: (planId: string, key: string) => boolean,
): string[] =>
  appliedChanges(changes, day).reduce((held, change) => held.filter((key) => offers(change.planId, key)), [...keys]);
