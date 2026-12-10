import { describe, expect, it } from 'vitest';
import { createDb } from './client.ts';

describe('createDb', () => {
  // SAFETY: mutation check: removed idle_timeout -> the option is null (connections never close) and this test failed
  it('closes an idle connection after 30 s, so an old revision gives its slots back after a deploy', async () => {
    const db = createDb('postgres://app:pw@localhost:1/credalent');
    expect(db.$client.options.idle_timeout).toBe(30);
    await db.$client.end();
  });
});
