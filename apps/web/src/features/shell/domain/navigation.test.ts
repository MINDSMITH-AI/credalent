import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { activeScreen, canOpen, inMenu, navigation } from './navigation.ts';
import { parseTheme } from './shell.ts';

const appDir = new URL('../../../app/', import.meta.url).pathname;
const GROUPS = '(recruiter)/app/settings/groups/page.tsx';

// "(recruiter)/app/inbox/page.tsx" -> "/app/inbox": route groups do not appear in the URL.
const pages = globSync('**/page.tsx', { cwd: appDir }).map((file) => ({
  file,
  path: `/${dirname(file)
    .split('/')
    .filter((segment) => segment !== '.' && !/^\(.*\)$/.test(segment))
    .join('/')}`,
}));
/** The candidate profile for a job: guarded by the job scope, not by a section's entry (see its test below). */
// SAFETY: mutation check: added an unguarded candidates/(profile)/[candidateId]/history/page.tsx -> the "guards itself" test failed
const PROFILE = '(recruiter)/app/candidates/(profile)/[candidateId]/page.tsx';
/** The comparison of a job's candidates (AIV-P1-047): guarded by the job scope too, inside the job layout. */
const COMPARE = '(recruiter)/app/jobs/(job)/[jobId]/compare/page.tsx';
/** Message candidates (AIV-P2-073): guarded by the job scope and `candidate.message`, inside the job layout. */
const MESSAGE = '(recruiter)/app/jobs/(job)/[jobId]/message/page.tsx';
/** The CV upload link's page (AIV-P1-231): guarded by the link, which opens only for the member it was issued to. */
const UPLOAD = '(recruiter)/app/upload/[token]/page.tsx';
/** The connector's confirm page (AIV-P1-548): guarded by the confirmation, which opens only for the member it was made for. */
const CONFIRM = 'app/connector/confirm/[confirmationId]/page.tsx';
const appPages = pages.filter(({ path }) => path === '/app' || path.startsWith('/app/'));

describe('navigation map (ADR-002 item 4)', () => {
  // AIV-P2-154: no page answers /app/pool (404). The words are packages/i18n/test/copy.test.ts.
  it('AIV-P1-778 F38: Groups lights Team, as People and Roles do', () => {
    for (const path of ['/app/settings/members', '/app/settings/members/roles', '/app/settings/groups'])
      expect(activeScreen(path), path).toBe('team');
    expect(activeScreen('/app/settings/library')).toBe('settings');
  });

  it('the talent pool is gone', () => {
    expect(pages.map(({ path }) => path)).not.toContain('/app/pool');
  });

  // SAFETY: mutation check: deleted app/(recruiter)/app/inbox/page.tsx -> "every map entry has a page" failed
  it('every map entry has a page', () => {
    const routed = new Set(pages.map(({ path }) => path));
    expect(navigation.filter(({ path }) => !routed.has(path)).map(({ path }) => path)).toEqual([]);
  });

  // SAFETY: mutation check: removed the value entry from navigation -> "every section page under /app (/app/<section>) has a map entry" failed
  it('every section page under /app (/app/<section>) has a map entry', () => {
    const mapped = new Set<string>(navigation.map(({ path }) => path));
    const sections = appPages.filter(({ path }) => path.split('/').length <= 3);
    expect(sections.filter(({ path }) => !mapped.has(path)).map(({ file }) => file)).toEqual([]);
  });

  // SAFETY: mutation check: inbox page passed screen="jobs" -> this test failed
  // A page inside a section (/app/jobs/new) guards itself with its section's entry.
  // SAFETY: mutation check: removed requireScreen('candidates') from the Candidates page -> this test failed
  it('every page under /app guards itself with its own map entry', () => {
    for (const { file, path } of appPages.filter(
      (page) =>
        !page.file.includes('/(job)/[jobId]/') &&
        page.file !== PROFILE &&
        page.file !== COMPARE &&
        page.file !== MESSAGE &&
        page.file !== UPLOAD &&
        page.file !== CONFIRM,
    )) {
      // Groups lights Team but opens under Settings' guard, as before (AIV-P1-778): who may open it is unchanged.
      const id = file === GROUPS ? 'settings' : (activeScreen(path) ?? '?');
      const source = readFileSync(join(appDir, file), 'utf8');
      expect(source, file).toMatch(new RegExp(`(screen=|requireScreen\\()["']${id}["']`));
    }
  });

  // SAFETY: mutation check: loaded the job without openUploadLink on the upload page -> this test failed
  // The CV upload link's page (AIV-P1-231) has no section: it opens only the signed-in admin's or recruiter's own link,
  // in their active workspace, through intake's openUploadLink, which checks the role, the member and the link.
  it('the CV upload page opens only through the member’s own link', () => {
    const source = readFileSync(join(appDir, UPLOAD), 'utf8');
    expect(source).toMatch(/const jobId = await getIntake\(\)\.openUploadLink\(ctx, token\);/);
    expect(source).toMatch(/return jobId \? getJobs\(\)\.getJob\(ctx, jobId\) : null;/);
  });

  // SAFETY: mutation check: dropped `if (!loaded) notFound()` from the confirm page -> this test failed
  // It has no section: `loadConfirm` opens only the signed-in member's own confirmation, in their active workspace, and
  // `personStep` authorises the tool's action on the stored record's job (tests/integration/src/mcp-person-confirm.test.ts).
  it('the connector confirm page opens only through the member’s own confirmation', () => {
    const source = readFileSync(join(appDir, CONFIRM), 'utf8');
    expect(source).toMatch(/const loaded = await loadConfirm\(confirmationId\);\n {2}if \(!loaded\) notFound\(\);/);
  });

  // SAFETY: mutation check: removed loadJob from the job layout -> this test failed
  // A job's pages are open to its granted hiring owners and interviewers too (AIV-P1-012), so they have no screen entry:
  // the job layout refuses a job the member cannot view (job.view), before any of them renders.
  it("every job page sits under the job layout, which loads the job through the member's job scope", () => {
    const jobPages = appPages.filter(({ file }) => file.includes('/(job)/[jobId]/'));
    expect(jobPages.length).toBeGreaterThan(0);
    const layout = jobPages[0]?.file.replace(/\[jobId\]\/.*$/, '[jobId]/layout.tsx') ?? '';
    const source = readFileSync(join(appDir, layout), 'utf8');
    expect(source).toMatch(/await loadJob\(/);
    expect(source).toMatch(/notFound\(\)/);
  });

  // SAFETY: mutation check: removed `if (profile === 'forbidden') forbidden();` from the profile page -> this test failed
  // SAFETY: mutation check: removed `if (compare === 'forbidden') forbidden();` from the comparison page -> this test failed
  // A candidate's profile for a job (AIV-P1-043) and a job's comparison (AIV-P1-047) are open to that job's granted
  // hiring owners and interviewers too, so they have no screen entry either: the page's loader decides through the
  // member's job scope, and the page renders its refusals.
  it.each([
    ['the candidate profile page', PROFILE, 'loadProfile'],
    ['the comparison page', COMPARE, 'loadCompare'],
    ['Message candidates', MESSAGE, 'loadMessage'],
  ])("%s loads through the member's job scope and renders 403 and 404", (_, file, loader) => {
    const source = readFileSync(join(appDir, file), 'utf8');
    expect(source).toMatch(new RegExp(`await ${loader}\\(`));
    expect(source).toMatch(/=== 'forbidden'\) forbidden\(\)/);
    expect(source).toMatch(/=== 'notFound'\) notFound\(\)/);
  });

  it('marks the section a path belongs to, the longest match winning', () => {
    expect(activeScreen('/app')).toBe('desk');
    expect(activeScreen('/app/jobs')).toBe('jobs');
    expect(activeScreen('/app/jobs/123/pack')).toBe('jobs');
    expect(activeScreen('/app/candidates/abc')).toBe('candidates');
    expect(activeScreen('/app/jobsboard')).toBe('desk');
    expect(activeScreen('/app/settings')).toBe('settings');
    expect(activeScreen('/app/settings/members/roles')).toBe('team');
    expect(activeScreen('/app/settings/members/0190d4a2')).toBe('team');
    expect(activeScreen('/')).toBeUndefined();
  });

  // SAFETY: mutation check: changed the inbox entry's capability to member -> this test failed (an interviewer opens it)
  it('opens a screen only with its capability and, when it has one, its flag', () => {
    const flagged = { ...navigation[0], flag: 'beta' };
    expect(canOpen(navigation[0], ['member', 'recruiter'], new Set())).toBe(true);
    expect(canOpen(navigation[0], [], new Set())).toBe(false);
    // Hiring owners and interviewers hold `member` only: the desk, jobs and interviews (AIV-P1-091, AIV-P2-002), and
    // their own account page (AIV-P1-228).
    const opened = navigation
      .filter((entry) => canOpen(entry, ['member'], new Set(['inbox', 'candidates'])))
      .map((e) => e.id);
    // AIV-P2-208: the team pages open for every member, so each page's loader answers the 403 (never a 404); the
    // sidebar lists "Team" only for the owner and admins.
    expect(opened).toEqual(['desk', 'jobs', 'interviews', 'team', 'help', 'account', 'notifications']);
    const team = navigation.find((entry) => entry.id === 'team');
    // SAFETY: mutation check: inMenu answered true for every member -> this test failed
    expect(team && inMenu(team, ['member', 'recruiter'])).toBe(false);
    expect(team && inMenu(team, ['member', 'recruiter', 'admin'])).toBe(true);
    expect(navigation.filter((entry) => !inMenu(entry, ['member'])).map((e) => e.id)).toEqual(['team']);
    expect(canOpen(flagged, ['member', 'recruiter'], new Set())).toBe(false);
    expect(canOpen(flagged, ['member', 'recruiter'], new Set(['beta']))).toBe(true);
  });
});

const ids = (flags: string[]) =>
  navigation.filter((entry) => canOpen(entry, ['member', 'recruiter'], new Set(flags))).map(({ id }) => id);

describe('unbuilt sections (AIV-P1-095)', () => {
  it('every section a recruiter holds is in the sidebar: nothing is flagged off', () => {
    expect(ids([])).toEqual([
      'desk',
      'inbox',
      'jobs',
      'interviews',
      'candidates',
      'packs',
      'value',
      'team',
      'help',
      'settings',
      'account',
      'notifications',
    ]);
  });

  it('no unflagged entry opens a page that says it is not available yet (AIV-P1-330)', () => {
    for (const { path, flag } of navigation) {
      const file = pages.find((page) => page.path === path)?.file ?? '';
      const source = readFileSync(join(appDir, file), 'utf8');
      if (flag === null) expect(source, path).not.toContain('<Placeholder');
    }
  });
});

describe('parseTheme', () => {
  it('accepts light and dark and turns anything else into system, so a tampered cookie cannot reach data-theme', () => {
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('"><script>')).toBe('system');
    expect(parseTheme(undefined)).toBe('system');
  });
});
