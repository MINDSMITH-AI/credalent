// The one-off re-assessments, each run by the owner once after its deploy (in Azure, as a worker-image job, like
// `reread`: docs/runbooks/pilot-environment.md); a rerun finds none left and writes nothing:
// - `pnpm --filter worker backfill-verified` (AIV-P1-263): each candidate whose latest result predates verified levels;
// - `pnpm --filter worker rescore-capped` (AIV-P1-271): each candidate whose latest result was scored before the cap at
//   the level the job needs, so no ranking mixes the two formulas;
// - `pnpm --filter worker rescore-cv-lines` (AIV-P1-285): every candidate, so one CV line widens "up to" once everywhere;
//   only results that change are stored.
// All three leave closed jobs alone (AIV-P1-766); one catches up when a person reopens it.
// Connects as DATABASE_URL (the app role, under row-level security). The model writes each new result's "What it rests
// on" line, within the workspace's daily AI budget, so it needs AZURE_OPENAI_RESOURCE_NAME, as the worker does.
import {
  createCappedRescoreJob,
  createCvLineRescoreJob,
  createVerifiedBackfillJob,
} from '@credalent/assessment/composition';
import { createAiClient, providerFromEnv } from '@credalent/ai';
import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db';
import { readEvidenceForJobAsSystem } from '@credalent/evidence/composition';
import { createApplicationReads } from '@credalent/intake/composition';
import { createApprovedRubricReads, readJobAsSystem } from '@credalent/jobs/composition';
import { log } from '@credalent/observability';
import { createAiCallLedger, createAiTokenBudget, createWorkspaceDirectory } from '@credalent/workspaces/composition';
import { z } from 'zod';
import { credentialFor } from './credentials.ts';
import { identifiersOf } from './identifiers.ts';
import { systemConsumer } from './serviceBus.ts';

// Read before the pool opens, so a wrong argument stops with nothing to close.
const JOBS = {
  'backfill-verified': createVerifiedBackfillJob,
  'rescore-capped': createCappedRescoreJob,
  'rescore-cv-lines': createCvLineRescoreJob,
};
const name = z.enum(['backfill-verified', 'rescore-capped', 'rescore-cv-lines']).parse(process.argv[2]);

const env = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    AZURE_CLIENT_ID: z.string().optional(),
    // As the worker's (main.ts): the "What it rests on" line is a light task.
    AI_LIGHT_DEPLOYMENT: z.enum(['on', 'off']).default('off'),
  })
  .parse(process.env);
// Two connections: each job's transaction holds one while the model's budget is charged on the other (AIV-P1-423); a
// wait for one fails rather than hangs.
const db = createDb(env.DATABASE_URL, { max: 2, acquireTimeoutMs: 30_000 });
const now = () => new Date();

const reassess = systemConsumer(
  'every workspace, one job per transaction; each runs under its workspace id and RLS',
  JOBS[name]({
    db,
    // Active workspaces only, as `reread`: a suspended one catches up at its next re-assessment.
    workspaceIds: async () =>
      (await createWorkspaceDirectory(db).listStatuses()).filter((w) => w.status === 'active').map((w) => w.id),
    audit: createAudit(db, now),
    ...createApprovedRubricReads(),
    evidenceForJob: readEvidenceForJobAsSystem,
    applications: createApplicationReads(),
    jobOpen: async (...args) => (await readJobAsSystem(...args))?.stage !== 'closed',
    ai: createAiClient({
      provider: providerFromEnv(process.env, credentialFor(env.AZURE_CLIENT_ID)),
      budget: createAiTokenBudget(db),
      ledger: createAiCallLedger(db),
      light: env.AI_LIGHT_DEPLOYMENT === 'on',
    }),
    identifiersOf,
    now,
  }),
);

try {
  // Counts only, never a candidate or a score (AGENTS.md 1.2).
  const { workspaces, jobsChecked } = await reassess();
  log.info({ job: name, workspaces, jobsChecked }, 'one-off re-assessment done');
} catch (error) {
  log.error(
    { job: name, 'error.type': error instanceof Error ? error.name : 'unknown' },
    'one-off re-assessment failed',
  );
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
