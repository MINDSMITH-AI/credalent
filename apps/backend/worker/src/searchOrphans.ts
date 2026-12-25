// The one-off clean-up of search vectors whose evidence item is gone (AIV-P1-575): `pnpm --filter worker search-orphans`,
// run by the owner once after the guarded write is live everywhere (a worker-image job, docs/runbooks/pilot-environment.md).
// Connects as DATABASE_URL (the app role, under row-level security).
import { createDb } from '@credalent/db';
import { createSearchOrphanCleanup } from '@credalent/evidence/composition';
import { log } from '@credalent/observability';
import { createWorkspaceDirectory } from '@credalent/workspaces/composition';
import { z } from 'zod';
import { systemConsumer } from './serviceBus.ts';

const env = z.object({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) }).parse(process.env);
const db = createDb(env.DATABASE_URL, { max: 1 });
const directory = createWorkspaceDirectory(db);

const cleanup = systemConsumer(
  'every workspace in its own transaction; each reads and deletes only its own vectors under its RLS',
  createSearchOrphanCleanup({
    db,
    // Every status: a suspended workspace can hold orphans too.
    workspaceIds: async () => (await directory.listStatuses()).map((w) => w.id),
  }),
);

try {
  // Counts only, never a candidate, an item or a vector (AGENTS.md 1.2).
  const { workspaces, vectors } = await cleanup();
  // Named fields: the log allowlist redacts a bare `workspaces` or `vectors`, as it did on the first runs.
  log.info(
    { 'credalent.search.orphan_workspaces': workspaces, 'credalent.search.orphan_vectors': vectors },
    'orphaned search vectors removed',
  );
} catch (error) {
  log.error({ 'error.type': error instanceof Error ? error.name : 'unknown' }, 'search orphan clean-up failed');
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
