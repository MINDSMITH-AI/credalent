import { verifiedScore, type CompetencyResult } from '@credalent/assessment';
import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { t } from './a11y.ts';

export const AP = 'ap@example.com';

/** Runs `fn` in AP's "Demo" workspace (seed.ts), as the app does: row-level security on. */
export async function inDemo<T>(fn: Parameters<typeof withWorkspace<T>>[2]) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const [user] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${AP}`);
    const workspaceId = (await createWorkspaces(db, createAudit(db)).activeWorkspace(user?.id ?? '')) ?? '';
    return await withWorkspace(db, workspaceId, fn);
  } finally {
    await db.$client.end();
  }
}

/**
 * A seeded candidate's latest stored result on Demo's Senior AI Engineer, as assess() computed it in seed.ts
 * (AIV-P1-073): specs read a score from here, never type one. `verifiedPercent` is the independently corroborated
 * share as Simple mode shows it ("N% verified"), null when not yet available (ranking simple.ts `verifiedPercent`).
 */
export async function seededScore(name: string) {
  const [row] = await inDemo(async (tx) => {
    // jobs.job is job-scoped too (app.job_scope): AP is Demo's admin, who sees every job.
    await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
    return tx.execute<{
      backed: number;
      upTo: number;
      meets: number;
      count: number;
      competencies: CompetencyResult[];
    }>(sql`
      select r.backed_score as backed, r.upper_bound as "upTo", r.meets_need as meets, r.competency_count as count,
        r.competencies
      from assessment.result r join candidates.person p on p.id = r.candidate_id join jobs.job j on j.id = r.job_id
      where p.display_name = ${name} and j.title = 'Senior AI Engineer'
      order by r.assessed_at desc limit 1`);
  });
  if (!row) throw new Error(`${name} has no stored result on Senior AI Engineer.`);
  const verified = verifiedScore(row);
  return {
    ...row,
    verifiedPercent: row.backed > 0 && verified !== null ? Math.round((100 * verified) / row.backed) : null,
    // Mirrors loadProfile.ts (competencies a claim would lift), so only the wording is checked here; the count is
    // unit-tested in loadProfile.test.ts.
    openClaims: row.competencies.filter((c) => (c.countedLevel ?? c.claimedLevel) > c.proven.level).length,
  };
}

/**
 * A stored score in the one notation (AIV-P1-328), as the app's formatScore words it: `caption` ("N of 100 backed by
 * evidence · up to M if claims hold") and `cell`, a table cell's text ("N of 100up to M if claims hold"). No range when
 * no claim would lift the score. It has no claims-only band branch ("up to 40–49"), so it does not word a 0-backed row
 * in a band.
 */
export function scoreText({ backed, upTo }: { backed: number; upTo: number }) {
  const open = upTo > backed;
  return {
    caption: open ? t('score.backedUpToCompact', { backed, upTo }) : t('score.backed', { backed }),
    cell: t('score.ofHundred', { score: backed }) + (open ? t('score.upToCompact', { upTo }) : ''),
  };
}

/**
 * The evidence profile's fit line for a seeded candidate, as CandidateProfile.tsx words it, ending at `rank`; without
 * one, the line up to its rank, for a candidate whose rank other specs' assessments may move.
 */
export async function fitLine(name: string, rank?: string) {
  const s = await seededScore(name);
  return [
    t('score.backed', { backed: s.backed }),
    // No range when no claim would lift the score (ScoreWithUncertainty's caption).
    ...(s.upTo > s.backed ? [t('candidateProfile.upTo', { upTo: s.upTo, claims: s.openClaims })] : []),
    t('candidateProfile.meetsNeed', { meets: s.meets, count: s.count }),
    ...(rank ? [rank] : []),
  ].join(' · ');
}
