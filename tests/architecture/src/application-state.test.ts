import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { walk } from './rules.ts';

/**
 * Who is assessed is decided in one place (AIV-P1-321): `features/application-state`. No other feature reads the intake
 * stage as "not yet assessed" (`stage === 'new'`, `NOT_YET_ASSESSED`, `listNewApplications` without the assessed filter),
 * so two pages cannot count the same people differently.
 */
const OWN = 'apps/web/src/features/application-state/';
const OFFENDING = /stage\s*===\s*['"](?:new|first_pass_done)['"]|NOT_YET_ASSESSED/;
// The Inbox loader is the one reader of `listNewApplications`, and filters it through `stillToAssess`.
const INBOX = 'apps/web/src/features/inbox/services/loadInbox.ts';

function derivesAssessedItself(root: string): string[] {
  const found: string[] = [];
  for (const path of walk(join(root, 'apps/web/src'))) {
    if (!/\.tsx?$/.test(path) || /\.test\.tsx?$/.test(path)) continue;
    const file = relative(root, path).split('\\').join('/');
    if (file.startsWith(OWN)) continue;
    const text = readFileSync(path, 'utf8');
    if (OFFENDING.test(text)) found.push(`${file} reads the intake stage as not assessed`);
    if (text.includes('listNewApplications(') && !(file === INBOX && text.includes('stillToAssess(')))
      found.push(`${file} lists new applications without stillToAssess`);
  }
  return found;
}

describe('Scenario: Assessed comes from one source (AIV-P1-321)', () => {
  // SAFETY: mutation check: put `a.stage === 'new'` back in features/desk/services/loadDesk.ts -> this test failed
  it('no feature outside application-state derives "not assessed" from the intake stage', () => {
    expect(derivesAssessedItself(join(import.meta.dirname, '..', '..', '..'))).toEqual([]);
  });
});
