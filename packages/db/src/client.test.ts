import { describe, expect, it } from 'vitest';
import { createDb } from './client.ts';

describe('createDb', () => {
  // Checked by removing idle_timeout: the option is then null (connections never close) and this test fails.
  it('closes an idle connection after 30 s, so an old revision gives its slots back after a deploy', async () => {
    const db = createDb('postgres://app:pw@localhost:1/credalent');
    expect(db.$client.options.idle_timeout).toBe(30);
    await db.$client.end();
  });
});
