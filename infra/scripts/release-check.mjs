// Promotion by digest (AIV-P1-122): the two decisions deploy-pilot.yml makes before it asks the owner to approve.
// Usage: node infra/scripts/release-check.mjs test-stage [sha]       prints the commit whose test stage succeeded
//        node infra/scripts/release-check.mjs digests release.json   re-reads ghcr.io and compares every digest
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const APPS = ['web', 'migrate', 'worker', 'ai-service'];

/** The first app whose registry digest is not the one release.json recorded, or undefined when all match. */
export function changedApp(release, registry) {
  return APPS.find((app) => release.images[app]?.split('@')[1] !== registry[app]);
}

/** deployments: test deployments newest first, each with its latest status `state`. Throws unless one succeeded. */
export function testedSha(deployments, wanted) {
  const passed = deployments.filter((d) => d.state === 'success');
  const hit = wanted ? passed.find((d) => d.sha === wanted) : passed[0];
  if (!hit) throw new Error(`no successful test stage for ${wanted || 'any commit'}: not deployed`);
  return hit.sha;
}

const gh = (path) => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8' }));

function main([cmd, arg]) {
  if (cmd === 'test-stage') {
    const repo = process.env.GITHUB_REPOSITORY;
    const deployments = gh(`repos/${repo}/deployments?environment=test&per_page=50`).map((d) => ({
      sha: d.sha,
      state: gh(`repos/${repo}/deployments/${d.id}/statuses?per_page=1`)[0]?.state,
    }));
    process.stdout.write(`${testedSha(deployments, arg)}\n`);
  } else if (cmd === 'digests') {
    const release = JSON.parse(readFileSync(arg, 'utf8'));
    const registry = Object.fromEntries(
      APPS.map((app) => {
        const ref = `${release.images[app].split('@')[0]}:${release.commit}`;
        const args = ['buildx', 'imagetools', 'inspect', ref, '--format', '{{.Manifest.Digest}}'];
        return [app, execFileSync('docker', args, { encoding: 'utf8' }).trim()];
      }),
    );
    const app = changedApp(release, registry);
    if (app) throw new Error(`digest changed for ${app}: not deployed`);
  } else throw new Error('usage: release-check.mjs test-stage [sha] | digests release.json');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
