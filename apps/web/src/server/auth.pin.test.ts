import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { customFetch } from 'next-auth';
import { describe, expect, it } from 'vitest';

// AIV-P1-401 (S-20): server/auth.ts leans on next-auth beta internals. This fails on any version change, so an upgrade
// is reviewed on purpose (run the sign-in e2e specs, then update the pins below), never picked up silently.
describe('next-auth pin', () => {
  it('stays on the reviewed beta, with the internals auth.ts relies on', () => {
    const installed = JSON.parse(readFileSync(join(process.cwd(), 'node_modules/next-auth/package.json'), 'utf8')) as {
      version: string;
    };
    expect(installed.version).toBe('5.0.0-beta.32');
    const declared = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(declared.dependencies['next-auth']).toBe('5.0.0-beta.32');
    expect(typeof customFetch).toBe('symbol');
  });
});
