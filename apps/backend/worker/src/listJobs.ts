// The one-off listing of jobs from before every open job was listed (owner, 18 Dec 2026, AIV-P1-668): `pnpm --filter worker list-approved-jobs`,
// run by the owner once after the deploy that ships it, only where the web app sends (OUTBOUND on: dev and test, never
// the pilot); in Azure as a worker-image job like the re-read (docs/runbooks/pilot-environment.md). Connects as
// DATABASE_URL (the app role, under row-level security). Rerunning lists nothing twice.
import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db';
import { createListingBackfill } from '@credalent/jobs/composition';
import { log } from '@credalent/observability';
import { clientsAsSystem, createWorkspaceDirectory } from '@credalent/workspaces/composition';
import { z } from 'zod';
import { systemConsumer } from './serviceBus.ts';
import { trials } from './trials.ts';

const env = z
  .object({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }), OUTBOUND: z.enum(['on', 'off']).default('off') })
  .parse(process.env);
// Where nothing may leave the app (the pilot), no job is listed: the web app's auto-listing follows the same switch.
if (env.OUTBOUND !== 'on') {
  log.error({}, 'listing approved jobs refused: OUTBOUND is not on');
  process.exit(1);
}
const db = createDb(env.DATABASE_URL, { max: 1 });
const directory = createWorkspaceDirectory(db, trials);
const backfill = createListingBackfill(db, createAudit(db), clientsAsSystem);

const listApproved = systemConsumer(
  'every active workspace in its own transaction, under its RLS; lists only jobs autoList takes',
  async () => {
    // Active only: a suspended workspace's listings are hidden, and a pending one has no jobs.
    const active = (await directory.listStatuses()).filter((w) => w.status === 'active');
    const named = await Promise.all(active.map((w) => directory.getSummary(w.id)));
    return backfill(named.flatMap((w) => (w ? [{ id: w.id, name: w.name }] : [])));
  },
);

try {
  // A count only, never a job title or workspace name (AGENTS.md 1.2).
  log.info({ listed: await listApproved() }, 'approved jobs listed');
} catch (error) {
  log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'listing approved jobs failed');
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
