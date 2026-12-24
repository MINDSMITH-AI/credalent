import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type BrowserContext, type FullConfig } from '@playwright/test';
import { signIn } from './src/auth.ts';

// Playwright global setup, after seed.ts: `next dev` compiles a route on its first request, which takes seconds on a CI
// runner. The first test to reach a route then spends its step timeouts on the compiler,
// not on the app (main went red that way: job-header's rubric page, the ops-audit and ops-suspend console pages).
// Opening every page once here compiles them all before any test starts, as a deployed build would have them.

const appDir = join(import.meta.dirname, '..', '..', 'apps', 'web', 'src', 'app');
/** Any id in a dynamic segment: the route compiles whether or not the record exists. */
const anyId = '00000000-0000-7000-8000-000000000000';

/** Every page route of apps/web as a URL path: route groups dropped, dynamic segments filled. */
const pagePaths = (): string[] =>
  readdirSync(appDir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /(^|\/)page(\.dev)?\.tsx$/.test(file))
    .map(
      (file) =>
        `/${file
          .split('/')
          .slice(0, -1)
          .filter((segment) => !segment.startsWith('(') && !segment.startsWith('[[...'))
          .map((segment) => (segment.startsWith('[') ? anyId : segment))
          .join('/')}`,
    );

/** Opens the paths four at a time: Turbopack compiles them in parallel. */
async function open(context: BrowserContext, paths: string[]) {
  const queue = [...paths];
  await Promise.all(
    Array.from({ length: Math.min(4, paths.length) }, async () => {
      const page = await context.newPage();
      for (let path = queue.shift(); path; path = queue.shift()) {
        // One page can hang under load (AIV-P1-573); a second load finds it compiled.
        const load = () => page.goto(path, { timeout: 120_000 });
        // The second load can itself be interrupted: a neighbouring page's compile reloads this one ("interrupted by
        // another navigation" to the same URL, seen on our faster runner, AIV-P1-721). That reload is the load: wait for it.
        await load()
          .catch(() => {
            console.warn(`warm.ts: ${path} did not load; trying once more`);
            return load();
          })
          .catch((error: unknown) => {
            if (!String(error).includes('interrupted by another navigation')) throw error;
            return page.waitForLoadState('load', { timeout: 120_000 });
          });
      }
      await page.close();
    }),
  );
}

/**
 * A real candidate profile: a made-up id answers 404 before the profile's data components load, so the first test to
 * open Sara's profile still waited on the compiler (seen on every shard once the ranking page grew). Follows the
 * ranking's own first candidate link, as the specs do.
 */
async function openRealProfile(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto('/app/jobs', { timeout: 120_000 });
  const ranking = await page
    .getByRole('link', { name: 'Senior AI Engineer' })
    .getAttribute('href', { timeout: 120_000 });
  if (!ranking) throw new Error('warm.ts: no ranking link');
  await page.goto(ranking, { timeout: 120_000 });
  const profile = await page
    .getByRole('table', { name: 'Ranked candidates' })
    .getByRole('link', { name: 'Sara Al Qahtani', exact: true })
    .getAttribute('href', { timeout: 120_000 });
  if (!profile) throw new Error('warm.ts: no candidate profile link');
  await page.goto(profile, { timeout: 120_000 });
  await page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' }).waitFor({ timeout: 120_000 });
  await page.close();
}

/**
 * A real job's stage pages: for a made-up id the job layout answers 404 before the stage page itself loads, so the
 * first test to click through Senior AI Engineer's steps still waited on the compiler (job-header on main, when no
 * earlier spec in its shard had opened them).
 */
async function openRealJobStages(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto('/app/jobs', { timeout: 120_000 });
  const href = await page.getByRole('link', { name: 'Senior AI Engineer' }).getAttribute('href', { timeout: 120_000 });
  const job = /^\/app\/jobs\/[0-9a-f-]+/.exec(href ?? '')?.[0];
  if (!job) throw new Error('warm.ts: no Senior AI Engineer link on /app/jobs');
  for (const stage of ['rubric', 'description', 'import', 'evidence', 'interviews', 'pack', 'candidates', 'compare'])
    await page.goto(`${job}/${stage}`, { timeout: 120_000 });
  await page.close();
}

/**
 * The real job's pages, both apps: the pilot-mode shard once warmed only made-up ids, so the pilot journey's first visit
 * to the rubric, ranking and compare pages compiled during its 5 s steps (traces of main runs 48303513131 and
 * 48410955935: first GET of /candidates 4.4 s, the next 0.8 s; the compare GET and the rubric POST still pending at 5 s).
 * Best effort: a warm-up only saves compile time, so a click lost before hydration must not fail the shard.
 */
const openRealPages = (context: BrowserContext) =>
  Promise.all(
    [openRealProfile, openRealJobStages].map((warmOne) =>
      warmOne(context).catch(() => console.warn(`warm.ts: ${warmOne.name} failed; its pages compile in the tests`)),
    ),
  );

/** Signs in through the mocked tenant (the proxy sends a request without a session to sign-in, uncompiled). */
async function signedIn(context: BrowserContext, baseURL: string, from: string, email: string) {
  const page = await context.newPage();
  await signIn(page, { email, from });
  await page.waitForURL((url) => url.origin === new URL(baseURL).origin && !url.pathname.includes('sign-in'));
  await page.close();
  return context;
}

// CI runs one project set per job (e2e.yml, `--project=<name>`): the pilot-mode shard warms only its own app, the
// others only the main app. A run with no --project and no spec file (locally) warms both.
const selected = process.argv.flatMap((arg) => (arg.startsWith('--project=') ? [arg.slice('--project='.length)] : []));
// A run that names spec files and no project (the PR smoke run, e2e.yml) warms the pilot-mode app only when one of them
// runs there: warming an app nobody opens cost the smoke job minutes (AIV-P1-729).
const files = process.argv.filter((arg) => arg.endsWith('.spec.ts'));
const pilotFile = (file: string) => file.endsWith('.pilot.spec.ts');
const warmsMain =
  selected.length > 0 ? selected.some((name) => name !== 'pilot-mode') : !files.length || !files.every(pilotFile);
const warmsPilot = selected.length > 0 ? selected.includes('pilot-mode') : !files.length || files.some(pilotFile);

export default async function warm(config: FullConfig) {
  const baseURLOf = (name: string) => {
    const url = config.projects.find((project) => project.name === name)?.use.baseURL;
    if (!url) throw new Error(`warm.ts: the ${name} project has no baseURL`);
    return url;
  };
  const browser = await chromium.launch();
  try {
    const paths = [...pagePaths(), '/app/interviews?show=list'];
    const candidate = paths.filter((path) => path.startsWith('/candidates/me'));
    const warmMain = async () => {
      const baseURL = baseURLOf('gallery');
      // AP (seed.ts) reaches the recruiter pages; the console pages compile for her too and answer 403.
      const [recruiterBase, candidateBase] = await Promise.all([
        browser.newContext({ baseURL }),
        browser.newContext({ baseURL }),
      ]);
      const [recruiter, candidateContext] = await Promise.all([
        signedIn(recruiterBase, baseURL, '/sign-in', 'ap@example.com'),
        signedIn(candidateBase, baseURL, '/candidates/sign-in', 'sara@example.com'),
      ]);
      await Promise.all([
        open(
          recruiter,
          paths.filter((path) => !candidate.includes(path)),
        ),
        open(candidateContext, candidate),
      ]);
      await openRealPages(recruiter);
    };
    // The candidate site is closed there (AIV-P2-094), so only the recruiter and console pages compile.
    const warmPilot = async () => {
      const baseURL = baseURLOf('pilot-mode');
      const recruiter = await signedIn(await browser.newContext({ baseURL }), baseURL, '/sign-in', 'ap@example.com');
      await open(
        recruiter,
        paths.filter((path) => !/^\/(?:candidates|jobs)(?:\/|$)/.test(path)),
      );
      await openRealPages(recruiter);
    };
    await Promise.all([...(warmsMain ? [warmMain()] : []), ...(warmsPilot ? [warmPilot()] : [])]);
  } finally {
    await browser.close();
  }
}
