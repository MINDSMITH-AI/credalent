import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P1-519: one Avatar and one initials rule, both in @credalent/ui.
const features = join(import.meta.dirname, '..', '..', '..', 'apps', 'web', 'src', 'features');
// Companies are tiles, not people: the sign-in disc, and the shell's two-word company initials (as in emails).
const ALLOWED = ['sign-in/components/AuthPage.tsx', 'shell/domain/shell.ts'];
const HAND_BUILT = /rounded-full[^>]*>\s*\{\s*\w*[iI]nitials|(?:const|function) \w*[iI]nitials\w*\s*[=(]/;

describe('no feature hand-builds initials', () => {
  // SAFETY: mutation check: restored the hand-built circle in job-evidence's EvidenceList -> this test failed
  it('uses the shared Avatar and initials helper', () => {
    const offenders = readdirSync(features, { recursive: true, encoding: 'utf8' }).filter(
      (file) =>
        /\.tsx?$/.test(file) &&
        !/\.test\./.test(file) &&
        !ALLOWED.includes(file) &&
        HAND_BUILT.test(readFileSync(join(features, file), 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
