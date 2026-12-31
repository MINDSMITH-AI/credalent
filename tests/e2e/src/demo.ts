import { verifiedScore, type CompetencyResult } from '@credalent/assessment';
import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { t } from './a11y.ts';

export const AP = 'ap@example.com';

/** An audit entry's note as `note`, wherever it is kept: a note about a person lives in audit.note (ADR-025). */
export const auditNoteText = sql`coalesce(note, (select n.text from audit.note n where n.id = note_id))`;
export const auditNote = sql`${auditNoteText} as note`;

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
 * share as Simple mode shows it ("N% confirmed by a second source"), null when not yet available (ranking simple.ts `verifiedPercent`).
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
 * no claim would lift the score. A claims-only row states its exact "up to" like any other (AIV-P1-488).
 */
export function scoreText({ backed, upTo }: { backed: number; upTo: number }) {
  const open = upTo > backed;
  return {
    caption: open ? t('score.backedUpToCompact', { backed, upTo }) : t('score.backed', { backed }),
    cell: t('score.ofHundred', { score: backed }) + (open ? t('score.upToCompact', { upTo }) : ''),
  };
}

/**
 * Demo's Senior AI Engineer ranking, as every screen counts it (AIV-P1-488, AIV-P1-782): `listed` is everyone still on
 * the job, `notAssessed` those with no result, or one that cites nothing and no CV read (Priya, Omar and Tarek). Read
 * from the database, never typed: other specs apply and assess people in "Demo".
 */
async function seededRanking() {
  const [counts] = await inDemo(async (tx) => {
    await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
    return tx.execute<{ listed: number; assessed: number }>(sql`
      select count(*)::int as listed,
        count(*) filter (where exists (select 1 from assessment.result r where r.job_id = a.job_id and r.candidate_id = a.person_id
          and (jsonb_path_exists(r.competencies, '$[*] ? (@.proven.itemIds.size() > 0 || @.claimItemIds.size() > 0)')
            or exists (select 1 from evidence.cv_parse c where c.candidate_id = a.person_id and c.status = 'parsed'))))::int as assessed
      from intake.application a join jobs.job j on j.id = a.job_id join candidates.person p on p.id = a.person_id
      -- A merged duplicate's application stays in the table but is not listed (AIV-P1-018).
      where j.title = 'Senior AI Engineer' and a.stage not in ('removed', 'withdrawn') and p.merged_into_id is null`);
  });
  const listed = counts?.listed ?? 0;
  return { listed, notAssessed: listed - (counts?.assessed ?? 0) };
}

/** The fit line's "#N of M · K not assessed yet" (see `seededRanking`); Demo's seeded scores share no band. */
export async function seededRank(rank: number) {
  const { listed, notAssessed } = await seededRanking();
  return t('candidateProfile.rank', { position: t('ranking.rankOf', { rank, total: listed }), notAssessed });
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
