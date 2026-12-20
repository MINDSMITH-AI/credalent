// Who can be added to a job from the workspace's candidates (AIV-P2-155). A free filter, before any AI call: pure,
// stored nowhere and worked out again each time, so new evidence brings a person back.

export const LEFT_OUT_REASONS = ['already_on_job', 'hired', 'withdrawn', 'archived', 'no_related_skills'] as const;
export type LeftOutReason = (typeof LEFT_OUT_REASONS)[number];

/** Another job's process that is under way. */
const IN_INTERVIEW = new Set(['interview', 'in_process', 'round2_shortlist']);
/** The stages that say how another job's process ended or where it got to. */
const OUTCOMES = ['not_advanced', 'round2_shortlist', 'withdrawn', 'removed'] as const;
export type ElsewhereOutcome = (typeof OUTCOMES)[number];

export type MatchingPerson = { id: string; displayName: string; archived: boolean; mergedIds: readonly string[] };
export type MatchingApplication = { personId: string; jobId: string; stage: string; receivedAt: Date };

export type EligiblePerson = {
  candidateId: string;
  displayName: string;
  arrived: 'applied_directly' | 'uploaded_by_team';
  inInterviewElsewhere: boolean;
  notAdvanced: boolean;
  /** Of the other job whose application arrived last among those with an outcome. */
  latestOutcome: { jobId: string; outcome: ElsewhereOutcome } | null;
  /** Still eligible and checked; a list shows them only when asked to. */
  hidden: boolean;
};

export type Eligibility = {
  eligible: EligiblePerson[];
  leftOut: Record<LeftOutReason, { candidateId: string; displayName: string }[]>;
};

/** Each person lands once: in `eligible`, or under the first reason that leaves them out. No score is ever read. */
export function eligibility(input: {
  jobId: string;
  openJobIds: ReadonlySet<string>;
  people: readonly MatchingPerson[];
  applications: readonly MatchingApplication[];
  /** By any of a person's record ids, as the three below. */
  appliedIds: ReadonlySet<string>;
  hiredIds: ReadonlySet<string>;
  /** A result on this rubric version keeps a person in; non-applicants get one from a match run (AIV-P2-021). */
  assessedIds: ReadonlySet<string>;
  unrelated: ReadonlySet<string>;
}): Eligibility {
  // As asked by the caller; stored ids come back in lower case.
  const jobId = input.jobId.toLowerCase();
  const byPerson = Map.groupBy(input.applications, (a) => a.personId);
  const eligible: EligiblePerson[] = [];
  const leftOut = Object.fromEntries(LEFT_OUT_REASONS.map((r) => [r, []])) as unknown as Eligibility['leftOut'];
  for (const person of input.people) {
    const ids = [person.id, ...person.mergedIds];
    const has = (set: ReadonlySet<string>) => ids.some((id) => set.has(id));
    const applications = ids.flatMap((id) => byPerson.get(id) ?? []);
    const reason: LeftOutReason | null = applications.some((a) => a.jobId === jobId)
      ? 'already_on_job'
      : has(input.hiredIds)
        ? 'hired'
        : applications.some((a) => a.stage === 'withdrawn') &&
            applications.every((a) => a.stage === 'withdrawn' || a.stage === 'removed')
          ? 'withdrawn'
          : person.archived
            ? 'archived'
            : input.unrelated.has(person.id) && !has(input.assessedIds)
              ? 'no_related_skills'
              : null;
    if (reason) {
      leftOut[reason].push({ candidateId: person.id, displayName: person.displayName });
      continue;
    }
    const inInterviewElsewhere = applications.some((a) => IN_INTERVIEW.has(a.stage) && input.openJobIds.has(a.jobId));
    const notAdvanced = applications.some((a) => a.stage === 'not_advanced');
    const latest = applications
      .flatMap((a) => {
        const outcome = OUTCOMES.find((o) => o === a.stage);
        return outcome ? [{ jobId: a.jobId, outcome, at: a.receivedAt.getTime() }] : [];
      })
      .toSorted((a, b) => b.at - a.at)[0];
    eligible.push({
      candidateId: person.id,
      displayName: person.displayName,
      arrived: has(input.appliedIds) ? 'applied_directly' : 'uploaded_by_team',
      inInterviewElsewhere,
      notAdvanced,
      latestOutcome: latest ? { jobId: latest.jobId, outcome: latest.outcome } : null,
      hidden: notAdvanced || inInterviewElsewhere,
    });
  }
  return { eligible, leftOut };
}
