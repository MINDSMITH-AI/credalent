// Promotion by digest (AIV-P1-122): the two decisions deploy-pilot.yml makes before it asks the owner to approve.
// Usage: node infra/scripts/release-check.mjs test-stage [sha]            prints "<sha> <run id>" of the release run that passed
//        node infra/scripts/release-check.mjs digests release.json <sha>  validates it, re-reads ghcr.io, compares every digest
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const APPS = ['web', 'migrate', 'worker', 'ai-service'];
const IMAGES = 'ghcr.io/mindsmith-ai/credalent';

/** release.json is a trust boundary: it must be for the commit promoted and pin every app by digest. Returns the digests. */
export function releaseDigests(release, sha) {
  if (release?.commit !== sha) {
    throw new Error(`release.json is not for ${sha}: not deployed`);
  }
  return Object.fromEntries(
    APPS.map((app) => {
      // Prefix compared as a string, never built into a pattern: an unescaped metacharacter would widen the match.
      const [prefix, pinned] = [`${IMAGES}/${app}@`, String(release.images?.[app])];
      const digest = pinned.startsWith(prefix)
        ? /^sha256:[0-9a-f]{64}$/.exec(pinned.slice(prefix.length))?.[0]
        : undefined;
      if (!digest) throw new Error(`release.json pins no ${app} digest: not deployed`);
      return [app, digest];
    }),
  );
}

/** The first app whose registry digest is not the one release.json recorded, or undefined when all match. */
export function changedApp(digests, registry) {
  return APPS.find((app) => digests[app] !== registry[app]);
}

/**
 * runs: release runs newest first ({ sha, conclusion, id, title }). Only a promote run (release.yml's run-name) reaches test:
 * a dev-only run concludes success without a test stage and is ignored. A promote run concludes success only when dev, test
 * and every test-stage check passed. A commit's newest promote run decides, so a later failed one makes it not promotable again.
 */
export function testedRun(all, wanted) {
  const runs = all.filter((r) => r.title === 'release: promote');
  const newest = runs.filter((r, i) => runs.findIndex((e) => e.sha === r.sha) === i);
  const hit = newest.find((r) => r.conclusion === 'success' && (!wanted || r.sha === wanted));
  if (!hit) throw new Error(`no successful test stage for ${wanted || 'any commit'}: not deployed`);
  return hit;
}

/** compareStatus: GitHub's compare of <sha>...main. Only a commit on main is promoted, never one dispatched from a tag or fork. */
export function onMain(sha, compareStatus) {
  if (compareStatus !== 'ahead' && compareStatus !== 'identical')
    throw new Error(`${sha} is not on main: not deployed`);
}

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' });

function main([cmd, arg, sha]) {
  if (cmd === 'test-stage') {
    const fields = ['run', 'list', '--workflow', 'release', '--branch', 'main', '--limit', '200'];
    const runs = JSON.parse(run('gh', [...fields, '--json', 'headSha,conclusion,databaseId,displayTitle'])).map(
      (r) => ({
        title: r.displayTitle,
        sha: r.headSha,
        conclusion: r.conclusion,
        id: r.databaseId,
      }),
    );
    const hit = testedRun(runs, arg);
    const repo = process.env.GITHUB_REPOSITORY;
    onMain(hit.sha, run('gh', ['api', `repos/${repo}/compare/${hit.sha}...main`, '--jq', '.status']).trim());
    process.stdout.write(`${hit.sha} ${hit.id}\n`);
  } else if (cmd === 'digests') {
    const digests = releaseDigests(JSON.parse(readFileSync(arg, 'utf8')), sha);
    const registry = Object.fromEntries(
      APPS.map((app) => [
        app,
        run('docker', [
          'buildx',
          'imagetools',
          'inspect',
          `${IMAGES}/${app}:${sha}`,
          '--format',
          '{{.Manifest.Digest}}',
        ]).trim(),
      ]),
    );
    const app = changedApp(digests, registry);
    if (app) throw new Error(`digest changed for ${app}: not deployed`);
  } else throw new Error('usage: release-check.mjs test-stage [sha] | digests release.json <sha>');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
