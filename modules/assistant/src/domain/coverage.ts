/**
 * A job's coverage as the desk counts it (the app's `coverageOf`, which a module cannot import): the competencies of the
 * assessed people still on the job, backed when proven above 0. A claim counts zero (AGENTS.md 1.6).
 */
export function jobCoverage(
  applications: readonly { personId: string; stage: string }[],
  rows: readonly { candidateId: string; skills: readonly { proven: number }[] }[],
) {
  const on = new Set(applications.filter((a) => a.stage !== 'removed').map((a) => a.personId));
  const assessed = rows.filter((r) => on.has(r.candidateId));
  const skills = assessed.flatMap((r) => r.skills);
  return { backed: skills.filter((s) => s.proven > 0).length, total: skills.length, assessed: assessed.length };
}
