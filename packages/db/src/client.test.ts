import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDb, POOLS } from './client.ts';

describe('createDb', () => {
  // Checked by removing idle_timeout: the option is then null (connections never close) and this test fails.
  it('closes an idle connection after 30 s, so an old revision gives its slots back after a deploy', async () => {
    const db = createDb('postgres://app:pw@localhost:1/credalent');
    expect(db.$client.options.idle_timeout).toBe(30);
    await db.$client.end();
  });
});

// AIV-P1-423 (R-09), AIV-P1-552. Opened under load on PostgreSQL in tests/integration/src/connection-limit.test.ts. One set
// of pools for each process: the web's bundles share theirs (apps/web/src/server/db.test.ts).
describe('Scenario: Pools fit the role limit', () => {
  const ROLE_LIMIT = 23;
  const perRevision = [...Object.values(POOLS.web), ...Object.values(POOLS.worker)].reduce((a, b) => a + b, 0);

  // SAFETY: mutation check: POOLS.web.main 10 -> this test failed (35)
  it("an old and a new revision of web and worker, and one owner's job, open at most 23", () => {
    expect(2 * perRevision + 1).toBeLessThanOrEqual(ROLE_LIMIT);
  });

  it('bootstrap-db.sh states the same arithmetic', () => {
    const script = readFileSync(new URL('../../../infra/scripts/bootstrap-db.sh', import.meta.url), 'utf8');
    const { web, worker } = POOLS;
    expect(script).toContain(
      `app_needs=$(( 2 * (${web.main} + ${web.side} + ${web.probe} + ${worker.main} + ${worker.side}) + 1 ))`,
    );
  });
});
